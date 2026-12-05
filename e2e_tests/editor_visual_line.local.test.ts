import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html")
    response.end('<!doctype html><div contenteditable="true" id="rich"><h2>Title</h2><p><strong>alpha</strong></p><p><br></p><p>omega</p></div><textarea id="plain"></textarea>')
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
            await tri.config.set("inputmaps", "V", "composite text.visual_line_start ; mode editorvisualline")
            await tri.config.set("inputmaps", "<Escape>", "composite unfocus | mode normal")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id(id)).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

test("V selects whole rich-text blocks across a heading and empty paragraph", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    const html = await driver.executeScript<string>(`
        const editor = document.getElementById("rich")
        const text = editor.querySelector("strong").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return editor.innerHTML
    `)
    const bounds = () => driver.executeScript<[number, number, number, number]>(`
        const editor = document.getElementById("rich")
        const selection = document.getSelection(), range = selection.getRangeAt(0)
        if (range.startContainer !== editor || range.endContainer !== editor) return [-1, -1, -1, -1]
        return [range.startOffset, range.endOffset, selection.anchorOffset, selection.focusOffset]
    `)
    await driver.actions().sendKeys("V").perform()
    expect(await bounds()).toEqual([1, 2, 1, 2])
    await driver.actions().sendKeys("j", "j").perform()
    expect(await bounds()).toEqual([1, 4, 1, 4])
    await driver.actions().sendKeys("k", "k", "k").perform()
    expect(await bounds()).toEqual([0, 2, 2, 0])
    // Leaving visual line mode deselects into the focus line's start.
    await driver.actions().sendKeys(Key.ESCAPE).perform()
    expect(await driver.executeScript<[boolean, string, number]>(`
        const selection = document.getSelection()
        return [
            selection.isCollapsed,
            selection.focusNode ? selection.focusNode.textContent : null,
            selection.focusOffset,
        ]
    `)).toEqual([true, "Title", 0])
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML')).toBe(html)
})

test("V selects complete textarea lines, including their newline", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "alpha\\nbeta\\ngamma"
        editor.setSelectionRange(8, 8)
    `)
    const selection = () => driver.executeScript<[number, number, string]>(`
        const editor = document.getElementById("plain")
        return [editor.selectionStart, editor.selectionEnd, editor.selectionDirection]
    `)
    await driver.actions().sendKeys("V").perform()
    expect(await selection()).toEqual([6, 11, "forward"])
    await driver.actions().sendKeys("j").perform()
    expect(await selection()).toEqual([6, 16, "forward"])
    await driver.actions().sendKeys("k", "k").perform()
    expect(await selection()).toEqual([0, 11, "backward"])
    // Leaving visual line mode deselects into the focus line's start.
    await driver.actions().sendKeys(Key.ESCAPE).perform()
    expect(await selection()).toEqual([0, 0, "forward"])
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("alpha\nbeta\ngamma")
})
