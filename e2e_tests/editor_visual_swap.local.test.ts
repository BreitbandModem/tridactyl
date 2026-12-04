import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html")
    response.end('<!doctype html><div contenteditable="true" id="rich"><h2>One</h2><p><strong>Two</strong></p><p>Three</p></div><textarea id="plain"></textarea>')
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
            await tri.config.set("inputmaps", "V", "composite text.visual_line_start ; mode editorvisualline")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id(id)).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

test("o swaps rich-text visual ends without changing selected text", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.querySelector("#rich strong").firstChild
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
    `)
    await driver.actions().sendKeys("v", "l", "l").perform()
    expect(await driver.executeScript<string>('return document.getSelection().toString()')).toBe("Tw")
    await driver.actions().sendKeys("o").perform()
    expect(await driver.executeScript<[number, number, string]>(`
        const s = document.getSelection()
        return [s.anchorOffset, s.focusOffset, s.toString()]
    `)).toEqual([2, 0, "Tw"])
    await driver.actions().sendKeys("l").perform()
    expect(await driver.executeScript<string>('return document.getSelection().toString()')).toBe("w")
})

test("o reverses textarea visual direction and the next h extends it", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "abcdef"
        editor.setSelectionRange(2, 2)
    `)
    const selection = () => driver.executeScript<[number, number, string]>(`
        const editor = document.getElementById("plain")
        return [editor.selectionStart, editor.selectionEnd, editor.selectionDirection]
    `)
    await driver.actions().sendKeys("v", "l", "l", "o").perform()
    expect(await selection()).toEqual([2, 4, "backward"])
    await driver.actions().sendKeys("h").perform()
    expect(await selection()).toEqual([1, 4, "backward"])
})

test("o reverses linewise anchor in a textarea and j/k continue from the other end", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "one\\ntwo\\nthree"
        editor.setSelectionRange(5, 5)
    `)
    const selection = () => driver.executeScript<[number, number, string]>(`
        const editor = document.getElementById("plain")
        return [editor.selectionStart, editor.selectionEnd, editor.selectionDirection]
    `)
    await driver.actions().sendKeys("V").perform()
    await driver.actions().sendKeys("j").perform()
    expect(await selection()).toEqual([4, 13, "forward"])
    await driver.actions().sendKeys("o").perform()
    expect(await selection()).toEqual([4, 13, "backward"])
    await driver.actions().sendKeys("k").perform()
    expect(await selection()).toEqual([0, 13, "backward"])
})

test("o swaps linewise DOM anchor/focus while preserving the selected blocks", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.querySelector("#rich strong").firstChild
        document.getSelection().setBaseAndExtent(text, 1, text, 1)
    `)
    await driver.actions().sendKeys("V").perform()
    await driver.actions().sendKeys("j").perform()
    const bounds = () => driver.executeScript<[number, number, number, number]>(`
        const s = document.getSelection(), r = s.getRangeAt(0)
        return [r.startOffset, r.endOffset, s.anchorOffset, s.focusOffset]
    `)
    expect(await bounds()).toEqual([1, 3, 1, 3])
    await driver.actions().sendKeys("o").perform()
    expect(await bounds()).toEqual([1, 3, 3, 1])
    await driver.actions().sendKeys("k").perform()
    expect(await bounds()).toEqual([0, 3, 3, 0])
})
