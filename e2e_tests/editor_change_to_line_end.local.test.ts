import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// C deletes from the caret to the end of the logical line and enters
// insert mode. The mode switch comes from the composite's second step,
// which runs only after the deletion's promise resolved, so typing the
// replacement cannot race the edit. With inputmodeblockunmapped the
// typed text also proves insert mode took over.

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html")
    response.end('<!doctype html><div contenteditable="true" id="rich"><p>alpha beta</p><p><strong>omega</strong></p></div><textarea id="plain"></textarea>')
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
            await tri.config.set("inputmaps", "C", "composite text.delete_to_line_end ; mode insert")
            await tri.config.set("inputmodeblockunmapped", "true")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id(id)).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

test("C deletes to the line end and typing replaces it, keeping formatting", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    const before = await driver.executeScript<string>(`
        const editor = document.getElementById("rich")
        const text = editor.querySelector("p").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return editor.innerHTML
    `)
    await driver.actions().sendKeys("C").perform()
    await driver.sleep(250)
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML'))
        .toBe('<p>al</p><p><strong>omega</strong></p>')
    await driver.actions().sendKeys("N", "E", "W").perform()
    await driver.sleep(200)
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML'))
        .toBe('<p>alNEW</p><p><strong>omega</strong></p>')
    // Deletion and replacement are separate native undo units.
    expect(await driver.executeScript<boolean>('return document.execCommand("undo")')).toBe(true)
    expect(await driver.executeScript<boolean>('return document.execCommand("undo")')).toBe(true)
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML')).toBe(before)
})

test("C deletes a textarea line's tail and typing replaces it", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "alpha beta\\ngamma"
        editor.setSelectionRange(2, 2)
        return true
    `)
    await driver.actions().sendKeys("C").perform()
    await driver.sleep(150)
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("al\ngamma")
    await driver.actions().sendKeys("N", "E", "W").perform()
    await driver.sleep(150)
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("alNEW\ngamma")
    // Deletion and replacement are separate native undo units.
    expect(await driver.executeScript<boolean>('return document.execCommand("undo")')).toBe(true)
    expect(await driver.executeScript<boolean>('return document.execCommand("undo")')).toBe(true)
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("alpha beta\ngamma")
})
