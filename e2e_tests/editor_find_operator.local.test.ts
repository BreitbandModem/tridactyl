import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"
import { EditorPages, openEditorPage, setEditorConfig } from "./editor_fixture"

jest.setTimeout(35000)

// f/t/F/T complete a pending d/c/y operator: dfx deletes through the
// found character, dtx up to it, dFx/dTx do the same backwards. The
// ordinary one-key capture is reused; Escape or a non-character key
// cancels the operator as well as the capture.

const pages = new EditorPages({
    "/": `<!doctype html>
        <div contenteditable="true" id="rich">
            <p id="line">alpha beta gamma</p>
            <p id="adj">axb</p>
            <p id="miss">abc</p>
            <p id="esc">abc</p>
        </div>
        <textarea id="plain"></textarea>`,
})

beforeAll(() => pages.listen())
afterAll(() => pages.close())
afterEach(quitDrivers)

async function openEditor(driver: Driver, id = "rich") {
    await setEditorConfig(driver, {
        d: "text.operator_start d",
        c: "text.operator_start c",
        y: "text.operator_start y",
        x: "text.delete_under_caret",
        p: "text.put_after",
        P: "text.put_before",
    }, { inputmodeblockunmapped: "true" })
    await openEditorPage(driver, pages.url("/"), id)
}

const place = (driver: Driver, id: string, offset: number) => driver.executeScript(`
    const node = document.getElementById(${JSON.stringify(id)}).firstChild
    document.getSelection().setBaseAndExtent(node, ${offset}, node, ${offset})
    return true
`)

const lineText = (driver: Driver, id: string) =>
    driver.executeScript<string>(`
        return document.getElementById(${JSON.stringify(id)}).textContent.replace(/\\u00a0/g, " ")
    `)

test("dfx deletes through the character in rich text", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "line", 0)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    await driver.sleep(200)
    expect(await lineText(driver, "line")).toBe(" beta gamma")
})

test("dtx deletes up to the character", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "line", 0)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("t").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    await driver.sleep(200)
    expect(await lineText(driver, "line")).toBe("a beta gamma")
})

test("dfx with the target adjacent deletes both characters, as Vim", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "adj", 0)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("x").perform()
    await driver.sleep(200)
    expect(await lineText(driver, "adj")).toBe("b")
})

test("dFx deletes backwards through the character", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "line", 9)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("F").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    await driver.sleep(200)
    expect(await lineText(driver, "line")).toBe("alph gamma")
})

test("dTx deletes backwards up to the character", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "line", 9)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("T").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    await driver.sleep(200)
    expect(await lineText(driver, "line")).toBe("alpha gamma")
})

test("yfx yanks the same range and leaves the caret alone", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "line", 0)
    await driver.actions().sendKeys("y").perform()
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    await driver.sleep(200)
    // Nothing deleted, and P pastes the yanked "alpha" at the caret.
    expect(await lineText(driver, "line")).toBe("alpha beta gamma")
    await driver.actions().sendKeys("P").perform()
    await driver.sleep(200)
    expect(await lineText(driver, "line")).toBe("alphaalpha beta gamma")
})

test("cfx deletes the range and enters insert mode at its start", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "line", 0)
    await driver.actions().sendKeys("c").perform()
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    await driver.sleep(200)
    await driver.actions().sendKeys("X").perform()
    await driver.sleep(150)
    expect(await lineText(driver, "line")).toBe("X beta gamma")
})

test("dtx with the target adjacent aborts and cancels the operator", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "adj", 0)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("t").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("x").perform()
    await driver.sleep(200)
    expect(await lineText(driver, "adj")).toBe("axb")
    // The abort returned to input mode with no operator pending.
    await driver.actions().sendKeys("x").perform()
    await driver.sleep(150)
    expect(await lineText(driver, "adj")).toBe("xb")
})

test("a missing target aborts and cancels the operator", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "miss", 0)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("z").perform()
    await driver.sleep(200)
    expect(await lineText(driver, "miss")).toBe("abc")
    await driver.actions().sendKeys("x").perform()
    await driver.sleep(150)
    expect(await lineText(driver, "miss")).toBe("bc")
})

test("Escape cancels both the capture and the pending operator", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "esc", 0)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys(Key.ESCAPE).perform()
    await driver.sleep(200)
    expect(await lineText(driver, "esc")).toBe("abc")
    await driver.actions().sendKeys("x").perform()
    await driver.sleep(150)
    expect(await lineText(driver, "esc")).toBe("bc")
})

test("dfx works in a textarea", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "alpha beta"
        editor.setSelectionRange(0, 0)
        return true
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    await driver.sleep(200)
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe(" beta")
})
