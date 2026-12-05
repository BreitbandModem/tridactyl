import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// ib and ab select inside or around the nearest pair of (), {} or [],
// nested by type - a deliberate superset of Vim, whose ib/ab are
// aliases for i(/a( only and whose braces are the separate iB/aB.
// They work as operator motions (dib, cib) and as visual selections
// (vib, vab).

const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html")
    const markup = request.url === "/rich"
        ? '<div contenteditable="true" id="editor"><p>keep (old) and {curly} and [square]</p><p>a (b (c) d) e</p><p>(a [b] c)</p><p>go (x) now</p></div>'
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
            await tri.config.set("inputmaps", "d", "text.operator_start d")
            await tri.config.set("inputmaps", "c", "text.operator_start c")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/${path}`)
    await driver.findElement(By.id("editor")).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

const place = (driver: Driver, paragraph: number, offset: number) => driver.executeScript(`
    const text = document.querySelectorAll("#editor p")[${paragraph}].firstChild
    document.getSelection().setBaseAndExtent(text, ${offset}, text, ${offset})
    return true
`)

const selectedText = (driver: Driver) => driver.executeScript<string>(
    'return document.getSelection().toString()')

test("ib selects inside whichever of (), {} or [] encloses the caret", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 0, 6)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "b").perform()
    expect(await selectedText(driver)).toBe("old")
    await place(driver, 0, 16)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "b").perform()
    expect(await selectedText(driver)).toBe("curly")
    await place(driver, 0, 28)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "b").perform()
    expect(await selectedText(driver)).toBe("square")
})

test("ab includes the brackets", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 0, 6)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("a", "b").perform()
    expect(await selectedText(driver)).toBe("(old)")
})

test("ib picks the innermost pair of nested brackets", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 1, 5)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "b").perform()
    expect(await selectedText(driver)).toBe("c")
    await place(driver, 1, 9)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "b").perform()
    expect(await selectedText(driver)).toBe("b (c) d")
})

test("mixed bracket types nest by their own kind", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 2, 2)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "b").perform()
    expect(await selectedText(driver)).toBe("a [b] c")
    await place(driver, 2, 4)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "b").perform()
    expect(await selectedText(driver)).toBe("b")
})

test("ib selects inside the next pair on the line", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 3, 0)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "b").perform()
    expect(await selectedText(driver)).toBe("x")
})

test("dib removes the bracket contents and keeps the brackets", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 0, 16)
    await driver.actions().sendKeys("d").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("i", "b").perform()
    await driver.sleep(200)
    expect(await driver.executeScript<string>('return document.querySelectorAll("#editor p")[0].textContent'))
        .toBe("keep (old) and {} and [square]")
})

test("ib works in textareas", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("editor")
        editor.value = "f(x) + g[y]"
        editor.setSelectionRange(2, 2)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "b").perform()
    expect(await selectedText(driver)).toBe("x")
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("a", "b").perform()
    expect(await selectedText(driver)).toBe("(x)")
})
