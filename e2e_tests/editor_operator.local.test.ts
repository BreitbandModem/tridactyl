import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    response.end('<!doctype html><div contenteditable="true" id="rich"><strong>bold </strong>word next<em> italic</em></div><textarea id="plain"></textarea>')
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
            await tri.config.set("inputmaps", "d", "text.operator_start d")
            await tri.config.set("inputmaps", "c", "text.operator_start c")
            await tri.config.set("inputmaps", "i", "mode insert")
            await tri.config.set("inputmodeblockunmapped", "true")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id(id)).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

test("dw and db use Vim word starts in a textarea", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "one   two three"
        editor.setSelectionRange(0, 0)
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("w").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("two three")
    await driver.executeScript('document.getElementById("plain").setSelectionRange(3, 3)')
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("b").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe(" three")
})

test("dw in rich text preserves neighboring formatting and Undo", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    const before = await driver.executeScript<string>(`
        const editor = document.getElementById("rich")
        const text = editor.childNodes[1]
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
        return editor.innerHTML
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("w").perform()
    expect(await driver.executeScript<string>('return document.getElementById("rich").textContent')).toBe("bold next italic")
    expect(await driver.executeScript<string>('return document.querySelector("#rich strong").textContent')).toBe("bold ")
    expect(await driver.executeScript<string>('return document.querySelector("#rich em").textContent')).toBe(" italic")
    expect(await driver.executeScript<boolean>('return document.execCommand("undo")')).toBe(true)
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML')).toBe(before)
})

test('di( and da( select the nested text object as an operator', async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    const value = 'say (outer (inner) tail) end'
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = ${JSON.stringify(value)}
        editor.setSelectionRange(${value.indexOf("inner") + 2}, ${value.indexOf("inner") + 2})
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("i", "(").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe('say (outer () tail) end')
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = ${JSON.stringify(value)}
        editor.setSelectionRange(${value.indexOf("inner") + 2}, ${value.indexOf("inner") + 2})
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("a", "(").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe('say (outer  tail) end')
})

test('ci" enters insert mode and replaces only the quoted contents', async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    const value = 'say “word” end'
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = ${JSON.stringify(value)}
        editor.setSelectionRange(${value.indexOf("word") + 2}, ${value.indexOf("word") + 2})
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.actions().sendKeys("i", '"').perform()
    await driver.actions().sendKeys("new").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe('say “new” end')
})

test("an unsupported key cancels the pending operator without editing the field", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "keep"
        editor.setSelectionRange(2, 2)
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("q").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("keep")
    // The abort returned to input mode by itself: editing continues
    // without Escape.
    await driver.actions().sendKeys("i").perform()
    await driver.actions().sendKeys("x").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("kexep")
})

test("Escape cancels a pending operator without editing the field", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "keep"
        editor.setSelectionRange(2, 2)
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys(Key.ESCAPE).perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("keep")
    await driver.actions().sendKeys("i").perform()
    await driver.actions().sendKeys("x").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("kexep")
})
