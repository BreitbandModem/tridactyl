import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// i' and a' select inside or around a single-quoted string, with
// Jira-style curly ‘’ as their open and close, and i`/a` do the same for
// backticks, which have no curly variants. Escaped quotes never pair.

const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    const markup = request.url === "/rich"
        ? '<div contenteditable="true" id="editor"><p>keep \'old\' tail</p><p>say <strong>\'bold </strong><em>and italic\'</em> done</p><p>code `x = 1` here</p><p>say ‘curly single’ done</p></div>'
        : '<textarea id="editor"></textarea>'
    response.end(`<!doctype html>${markup}`)
})
beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
})
afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})
afterEach(quitDrivers)

async function openEditor(driver: Driver, path: string) {
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "v", "mode editorvisual")
            await tri.config.set("inputmaps", "c", "text.operator_start c")
            await tri.config.set("inputmaps", "d", "text.operator_start d")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/${path}`)
    await driver.findElement(By.id("editor")).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

const selectedText = (driver: Driver) => driver.executeScript<string>(
    'return document.getSelection().toString()')

test("vi' selects inside a single-quoted string in rich text", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.querySelector("#editor p").firstChild
        document.getSelection().setBaseAndExtent(text, 7, text, 7)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("old")
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("a", "'").perform()
    expect(await selectedText(driver)).toBe("'old'")
})

test("vi' spans inline formatting", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    const html = await driver.executeScript<string>(`
        const editor = document.getElementById("editor")
        const text = editor.querySelector("em").firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return editor.innerHTML
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("bold and italic")
    expect(await driver.executeScript<string>('return document.getElementById("editor").innerHTML')).toBe(html)
})

test("ci' changes the quoted contents and keeps the quotes", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.querySelector("#editor p").firstChild
        document.getSelection().setBaseAndExtent(text, 7, text, 7)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("i", "'").perform()
    await driver.sleep(150)
    await driver.actions().sendKeys("n", "e", "w").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return document.getElementById("editor").innerHTML'))
        .toContain("<p>keep 'new' tail</p>")
})

test("da' deletes the quotes with their contents", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    const value = "a 'quoted' b"
    await driver.executeScript(`
        const editor = document.getElementById("editor")
        editor.value = ${JSON.stringify(value)}
        editor.setSelectionRange(4, 4)
        return true
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a", "'").perform()
    await driver.sleep(200)
    expect(await driver.findElement(By.id("editor")).getAttribute("value")).toBe("a  b")
})

test("vi` selects inside backticks", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = [...document.querySelectorAll("#editor p")][2].firstChild
        document.getSelection().setBaseAndExtent(text, 6, text, 6)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("x = 1")
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("a", "`").perform()
    expect(await selectedText(driver)).toBe("`x = 1`")
})

test("i' finds Jira-style curly single quotes", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = [...document.querySelectorAll("#editor p")][3].firstChild
        document.getSelection().setBaseAndExtent(text, 6, text, 6)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("curly single")
})

test("i' ignores escaped single quotes", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    const value = "'one \\'two\\' three'"
    await driver.executeScript(`
        const editor = document.getElementById("editor")
        editor.value = ${JSON.stringify(value)}
        editor.setSelectionRange(3, 3)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("one \\'two\\' three")
})
