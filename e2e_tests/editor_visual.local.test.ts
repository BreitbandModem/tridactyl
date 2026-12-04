import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html")
    response.end('<!doctype html><div contenteditable="true" id="rich"><div><strong>alpha</strong></div><div><em>bravo</em></div></div><textarea id="plain"></textarea>')
})

beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
})
afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})
afterEach(quitDrivers)

async function openEditor(driver: Driver, id: string) {
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "v", "mode editorvisual")
            await tri.config.set("inputmaps", "<Escape>", "composite unfocus | mode normal")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id(id)).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

test("v extends and reverses a rich-text selection; Esc keeps it selected", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    const html = await driver.executeScript<string>(`
        const editor = document.getElementById("rich")
        const text = editor.querySelector("strong").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return editor.innerHTML
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("l").perform()
    expect(await driver.executeScript<string>('return document.getSelection().toString()')).toBe("p")
    await driver.actions().sendKeys("h", "h").perform()
    expect(await driver.executeScript<string>('return document.getSelection().toString()')).toBe("l")
    await driver.actions().sendKeys(Key.ESCAPE).perform()
    expect(await driver.executeScript<string>('return document.getSelection().toString()')).toBe("l")
    await driver.actions().sendKeys(Key.ESCAPE).perform()
    expect(await driver.executeScript<string>('return document.getSelection().toString()')).toBe("l")
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML')).toBe(html)
})

test("v extends a textarea selection backward without losing its anchor", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "abc def"
        editor.setSelectionRange(3, 3)
    `)
    await driver.actions().sendKeys("v", "l").perform()
    const selection = () => driver.executeScript<[number, number, string]>(`
        const editor = document.getElementById("plain")
        return [editor.selectionStart, editor.selectionEnd, editor.selectionDirection]
    `)
    expect(await selection()).toEqual([3, 4, "forward"])
    await driver.actions().sendKeys("h", "h").perform()
    expect(await selection()).toEqual([2, 3, "backward"])
    await driver.actions().sendKeys(Key.ESCAPE).perform()
    expect(await selection()).toEqual([2, 3, "backward"])
    await driver.actions().sendKeys(Key.ESCAPE).perform()
    expect(await selection()).toEqual([2, 3, "backward"])
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("abc def")
})

test("v extends from one styled line to the next without changing HTML", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    const html = await driver.executeScript<string>(`
        const editor = document.getElementById("rich")
        const text = editor.querySelector("strong").firstChild
        document.getSelection().setBaseAndExtent(text, 1, text, 1)
        return editor.innerHTML
    `)
    await driver.actions().sendKeys("v", "j").perform()
    const selected = await driver.executeScript<string>('return document.getSelection().toString()')
    expect(selected).toContain("lpha")
    expect(selected).toContain("b")
    await driver.actions().sendKeys("k").perform()
    expect(await driver.executeScript<string>('return document.getSelection().toString()')).toBe("")
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML')).toBe(html)
})
