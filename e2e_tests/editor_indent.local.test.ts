import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"
import { EditorPages, openEditorPage, setEditorConfig } from "./editor_fixture"

jest.setTimeout(35000)

// >> and << change the nesting of the list item under the caret by
// giving the page its own Tab / Shift-Tab, as Jira does interactively;
// outside lists they decline. The fake page below nests list items the
// way a real editor would, and counts the keys it receives.

const pages = new EditorPages({
    "/": `<!doctype html>
        <div contenteditable="true" id="rich"><p>plain paragraph</p><ul id="list"><li id="one">alpha</li><li id="two">beta</li></ul><ul id="multi"><li id="m1"><p>one</p></li><li id="m2"><p>two</p></li><li id="m3"><p>three</p></li></ul></div>
        <textarea id="plain"></textarea>
        <script>
            window.tabCount = 0
            document.getElementById("rich").addEventListener("keydown", event => {
                if (event.key !== "Tab") return
                const selection = document.getSelection()
                const element = selection.focusNode.nodeType === 1
                    ? selection.focusNode : selection.focusNode.parentElement
                const item = element && element.closest("li")
                if (!item) return
                event.preventDefault()
                window.tabCount++
                // Real editors keep their caret across the move; so does
                // this fake, or the next key would find no selection.
                const point = [selection.focusNode, selection.focusOffset]
                if (event.shiftKey) {
                    const outer = item.parentElement.closest("li")
                    if (outer) {
                        const wrapper = item.parentElement
                        outer.after(item)
                        if (!wrapper.firstChild) wrapper.remove()
                    }
                } else {
                    const previous = item.previousElementSibling
                    if (previous && previous.tagName === "LI") {
                        let sublist = previous.querySelector("ul")
                        if (!sublist) {
                            sublist = document.createElement("ul")
                            previous.appendChild(sublist)
                        }
                        sublist.appendChild(item)
                    }
                }
                selection.setBaseAndExtent(point[0], point[1], point[0], point[1])
            })
        </script>`,
})

beforeAll(() => pages.listen())
afterAll(() => pages.close())
afterEach(quitDrivers)

async function openEditor(driver: Driver) {
    await setEditorConfig(driver, {
        ">>": "text.editor_indent",
        "<<": "text.editor_outdent",
        v: "mode editorvisual",
        V: "text.visual_line_start",
    })
    await openEditorPage(driver, pages.url("/"), "rich")
}

const place = (driver: Driver, id: string, offset: number) => driver.executeScript(`
    const element = document.getElementById(${JSON.stringify(id)})
    const node = element.firstChild && element.firstChild.nodeType === 3
        ? element.firstChild
        : element.querySelector("p").firstChild
    document.getSelection().setBaseAndExtent(node, ${offset}, node, ${offset})
    return true
`)

const nesting = (driver: Driver) => driver.executeScript<[string, number]>(`
    return [
        document.getElementById("list").innerHTML,
        window.tabCount,
    ]
`)

const multi = (driver: Driver) => driver.executeScript<[string, number]>(`
    return [
        document.getElementById("multi").innerHTML,
        window.tabCount,
    ]
`)

const resetTabs = (driver: Driver) => driver.executeScript("window.tabCount = 0")

test(">> nests the list item under the caret through the page's Tab", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "two", 1)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(200)
    expect(await nesting(driver)).toEqual(['<li id="one">alpha<ul><li id="two">beta</li></ul></li>', 1])
})

test("<< lifts a nested item back out", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "two", 1)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(200)
    await driver.actions().sendKeys("<").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys("<").perform()
    await driver.sleep(200)
    expect(await nesting(driver)).toEqual(['<li id="one">alpha</li><li id="two">beta</li>', 2])
})

test(">> declines in a paragraph without giving the page a Tab", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    const text = await driver.executeScript<HTMLElement>(`
        const paragraph = document.querySelector("#rich p")
        const node = paragraph.firstChild
        document.getSelection().setBaseAndExtent(node, 3, node, 3)
        return paragraph.textContent
    `)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(200)
    expect(await nesting(driver)).toEqual(['<li id="one">alpha</li><li id="two">beta</li>', 0])
    expect(text).toBe("plain paragraph")
})

test("visual line > indents the first selected line", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "two", 1)
    await driver.actions().sendKeys("V").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(300)
    expect(await nesting(driver)).toEqual(['<li id="one">alpha<ul><li id="two">beta</li></ul></li>', 1])
})

test("visual line > indents every selected line, not just the anchor", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "two", 1)
    await driver.actions().sendKeys("V").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys("k").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(300)
    // The selection reaches from the anchor on "two" up to "one": both
    // lines are indented bottom-up, so "two" nests under "one" and
    // "one", the first item, declines. The page counts the Tab it was
    // offered for both lines, including the declined one.
    expect(await nesting(driver)).toEqual(['<li id="one">alpha<ul><li id="two">beta</li></ul></li>', 2])
})

test("visual line > indents every line of a linewise selection", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "m1", 1)
    await driver.actions().sendKeys("V").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys("j").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(300)
    // Bottom-up: m2 nests under m1 first; m1, having no previous
    // sibling, then declines.
    expect(await multi(driver)).toEqual([
        '<li id="m1"><p>one</p><ul><li id="m2"><p>two</p></li></ul></li><li id="m3"><p>three</p></li>',
        2,
    ])
})

test("visual line > indents three selected lines bottom-up", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "m1", 1)
    await driver.actions().sendKeys("V").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys("j", "j").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(400)
    expect(await multi(driver)).toEqual([
        '<li id="m1"><p>one</p><ul><li id="m2"><p>two</p><ul><li id="m3"><p>three</p></li></ul></li></ul></li>',
        3,
    ])
})

test("visual line < outdents every selected line top-down", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "m1", 1)
    await driver.actions().sendKeys("V").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys("j", "j").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(400)
    // The caret returned to the first line, so select all three again.
    await resetTabs(driver)
    await driver.actions().sendKeys("V").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys("j", "j").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys("<").perform()
    await driver.sleep(400)
    // Top-down: m1 is already top-level and declines; m2 lifts out and
    // takes m3 with it; m3 then lifts out of m2, leaving three siblings.
    expect(await multi(driver)).toEqual([
        '<li id="m1"><p>one</p></li><li id="m2"><p>two</p></li><li id="m3"><p>three</p></li>',
        3,
    ])
})

test("visual > indents every line of a character selection", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "m1", 1)
    await driver.actions().sendKeys("v").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys("j").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(300)
    expect(await multi(driver)).toEqual([
        '<li id="m1"><p>one</p><ul><li id="m2"><p>two</p></li></ul></li><li id="m3"><p>three</p></li>',
        2,
    ])
})

test(">> declines in a textarea", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.findElement(By.id("plain")).click()
    await driver.actions().sendKeys(Key.F8).perform()
    const value = await driver.findElement(By.id("plain")).getAttribute("value")
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(200)
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe(value)
})
