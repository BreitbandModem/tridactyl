import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// f/t/F/T find a character on the caret's logical line; ; and , repeat or
// reverse the last find. r replaces the character under the caret. All
// five capture one key in the editorchar mode, which Escape or any
// non-character key cancels.

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html")
    response.end(`<!doctype html>
        <div contenteditable="true" id="rich">
            <p id="line">alpha Beta gamma</p>
            <p><strong id="strong">bold</strong> tail</p>
            <p id="broken">one two<br>three four</p>
            <p id="hard">ab<br>cd</p>
        </div>
        <textarea id="plain"></textarea>`)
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
            await tri.config.set("inputmaps", "f", "text.vim_find")
            await tri.config.set("inputmaps", "t", "text.vim_till")
            await tri.config.set("inputmaps", "F", "text.vim_find_backward")
            await tri.config.set("inputmaps", "T", "text.vim_till_backward")
            await tri.config.set("inputmaps", ";", "text.vim_find_repeat")
            await tri.config.set("inputmaps", ",", "text.vim_find_repeat_reverse")
            await tri.config.set("inputmaps", "r", "text.vim_replace")
            await tri.config.set("inputmaps", "h", "text.backward_char")
            await tri.config.set("inputmodeblockunmapped", "true")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id(id)).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

const focus = (driver: Driver) => driver.executeScript<[string, number]>(`
    const selection = document.getSelection()
    return [selection.focusNode.textContent, selection.focusOffset]
`)

test("f jumps within the line, ; repeats and , reverses", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.getElementById("line").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    expect(await focus(driver)).toEqual(["alpha Beta gamma", 4])
    await driver.actions().sendKeys(";").perform()
    expect(await focus(driver)).toEqual(["alpha Beta gamma", 9])
    await driver.actions().sendKeys(",").perform()
    expect(await focus(driver)).toEqual(["alpha Beta gamma", 4])
})

test("t stops before the character, F and T search backward", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.getElementById("line").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("t").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    expect(await focus(driver)).toEqual(["alpha Beta gamma", 3])
    await driver.executeScript(`
        const text = document.getElementById("line").firstChild
        document.getSelection().setBaseAndExtent(text, 9, text, 9)
        return true
    `)
    await driver.actions().sendKeys("F").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    expect(await focus(driver)).toEqual(["alpha Beta gamma", 4])
    await driver.executeScript(`
        const text = document.getElementById("line").firstChild
        document.getSelection().setBaseAndExtent(text, 9, text, 9)
        return true
    `)
    await driver.actions().sendKeys("T").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    expect(await focus(driver)).toEqual(["alpha Beta gamma", 5])
})

test("finds stay on the logical line and a miss leaves the caret and mode alone", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const second = [...document.getElementById("broken").childNodes]
            .find(node => node.nodeType === 3 && node.textContent.includes("three"))
        document.getSelection().setBaseAndExtent(second, 1, second, 1)
        return true
    `)
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("e").perform()
    expect(await focus(driver)).toEqual(["three four", 3])
    // No t after the caret on this line: a miss keeps the position.
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("t").perform()
    expect(await focus(driver)).toEqual(["three four", 3])
    // The miss ended the capture: h moves again.
    await driver.actions().sendKeys("h").perform()
    expect(await focus(driver)).toEqual(["three four", 2])
})

test("an uppercase target captures through Shift", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.getElementById("line").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("B").perform()
    expect(await focus(driver)).toEqual(["alpha Beta gamma", 6])
})

test("r replaces the character under the caret and keeps formatting", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.getElementById("strong").firstChild
        document.getSelection().setBaseAndExtent(text, 1, text, 1)
        return true
    `)
    await driver.actions().sendKeys("r").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("Q").perform()
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML'))
        .toContain('<strong id="strong">bQld</strong> tail')
})

test("r declines on a hard break and returns to input mode", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    const before = await driver.executeScript<string>(`
        const text = document.getElementById("hard").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return document.getElementById("rich").innerHTML
    `)
    await driver.actions().sendKeys("r").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("X").perform()
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML')).toBe(before)
    await driver.actions().sendKeys("h").perform()
    expect(await focus(driver)).toEqual(["ab", 1])
})

test("Escape and non-character keys cancel the capture", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    const before = await driver.executeScript<string>(`
        const text = document.getElementById("line").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return document.getElementById("rich").innerHTML
    `)
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys(Key.ESCAPE).perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys(Key.ENTER).perform()
    await driver.sleep(60)
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML')).toBe(before)
    await driver.actions().sendKeys("h").perform()
    expect(await focus(driver)).toEqual(["alpha Beta gamma", 1])
})

test("f walks forward with ; and , keeps walking backward past the start", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const plain = document.getElementById("plain")
        plain.value = "a.b.c.d.e.f"
        plain.setSelectionRange(4, 4)
        return true
    `)
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys(".").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([5, 5])
    await driver.actions().sendKeys(";").perform()
    await driver.actions().sendKeys(";").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([9, 9])
    // Every , continues backward, past the original starting point 4.
    await driver.actions().sendKeys(",").perform()
    await driver.actions().sendKeys(",").perform()
    await driver.actions().sendKeys(",").perform()
    await driver.actions().sendKeys(",").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([1, 1])
})

test("F walks backward with ; and , keeps walking forward past the start", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const plain = document.getElementById("plain")
        plain.value = "a.b.c.d.e.f"
        plain.setSelectionRange(6, 6)
        return true
    `)
    await driver.actions().sendKeys("F").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys(".").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([5, 5])
    // Every , continues forward; the first already passes the original
    // starting point 6.
    await driver.actions().sendKeys(",").perform()
    await driver.actions().sendKeys(",").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([9, 9])
})

test("find and replace work in textareas", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const plain = document.getElementById("plain")
        plain.value = "alpha beta"
        plain.setSelectionRange(2, 2)
        return true
    `)
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([4, 4])
    await driver.actions().sendKeys(";").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([9, 9])
    await driver.actions().sendKeys("r").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("X").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("alpha betX")
})

test("the indicator and field ring show editorchar while a find waits", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.getElementById("line").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("f").perform()
    await driver.sleep(120)
    // One-key capture is its own mode, not insert: the indicator's
    // class and the focused editor's colour follow it.
    expect(await driver.executeScript<[string, string]>(`
        const indicator = document.querySelector(".TridactylStatusIndicator")
        return [
            document.documentElement.dataset.tridactylFieldMode || "",
            indicator ? indicator.className : "",
        ]
    `)).toEqual(["editorchar", expect.stringContaining("TridactylModeeditorchar")])
    await driver.actions().sendKeys("a").perform()
    await driver.sleep(60)
    expect(await driver.executeScript<string>('return document.documentElement.dataset.tridactylFieldMode || ""'))
        .toBe("input")
})
