import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// Regression tests for mode stranding: a mode that blocks unmapped keys
// must not outlive the key that was supposed to finish it. The detector is
// h, which moves the caret in input mode but is unmapped (and therefore
// blocked) in the editoroperator and editorvisualline capture modes.

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html")
    response.end('<!doctype html><div contenteditable="true" id="rich"><p>alpha</p><p>two words</p></div>')
})

beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
})
afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})
afterEach(quitDrivers)

async function openEditor(driver: Driver) {
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "y", "text.operator_start y")
            await tri.config.set("inputmaps", "c", "text.operator_start c")
            await tri.config.set("inputmaps", "h", "text.vim_backward_char")
            await tri.config.set("inputmaps", "V", "text.visual_line_start")
            await tri.config.set("inputmodeblockunmapped", "true")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id("rich")).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

const caret = (driver: Driver) => driver.executeScript<[string, number]>(`
    const selection = document.getSelection()
    return [selection.focusNode.textContent, selection.focusOffset]
`)

test("a failed yy returns to input mode instead of stranding in operator mode", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    const place = (offset: number) => driver.executeScript(`
        const text = document.querySelector("#rich p").firstChild
        document.getSelection().setBaseAndExtent(text, ${offset}, text, ${offset})
        return true
    `)
    await place(2)
    await driver.actions().sendKeys("y").perform()
    await driver.sleep(60)
    // The transient failure: the DOM selection is outside the editor when
    // the second y completes the yank.
    await driver.executeScript(`
        document.getSelection().setBaseAndExtent(document.body, 0, document.body, 0)
        return true
    `)
    await driver.actions().sendKeys("y").perform()
    await driver.sleep(120)
    await place(2)
    await driver.actions().sendKeys("h").perform()
    await driver.sleep(120)
    expect(await caret(driver)).toEqual(["alpha", 1])
})

test("c followed by an unsupported key aborts back to input mode", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    const place = (offset: number) => driver.executeScript(`
        const text = document.querySelector("#rich p").firstChild
        document.getSelection().setBaseAndExtent(text, ${offset}, text, ${offset})
        return true
    `)
    await place(2)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    // j is no operator motion: Vim cancels the pending operator on it.
    await driver.actions().sendKeys("j").perform()
    await driver.sleep(120)
    await place(2)
    await driver.actions().sendKeys("h").perform()
    await driver.sleep(120)
    expect(await caret(driver)).toEqual(["alpha", 1])
    expect(await driver.executeScript<string[]>('return [...document.querySelectorAll("#rich p")].map(p => p.textContent)'))
        .toEqual(["alpha", "two words"])
})

test("a navigation key cancels the pending operator without editing", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.executeScript(`
        const text = document.querySelector("#rich p").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.sleep(60)
    // ArrowDown is not an operator motion and must not type either; it
    // cancels the operator and then reaches the page normally.
    await driver.actions().sendKeys(Key.ARROW_DOWN).perform()
    await driver.sleep(120)
    await driver.executeScript(`
        const text = document.querySelector("#rich p").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("h").perform()
    await driver.sleep(120)
    expect(await caret(driver)).toEqual(["alpha", 1])
    expect(await driver.executeScript<string>('return [...document.querySelectorAll("#rich p")].map(p => p.textContent).join()')).toBe("alpha,two words")
})

test("a multi-key operator prefix still completes its motion", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.executeScript(`
        const text = document.querySelectorAll("#rich p")[1].firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    // g alone is a prefix (ge, gE, gg): it must not trigger the abort.
    await driver.actions().sendKeys("g").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("e").perform()
    await driver.sleep(300)
    expect(await driver.executeScript<string[]>('return [...document.querySelectorAll("#rich p")].map(p => p.textContent)'))
        .toEqual(["alpha", "twowords"])
})

test("V d returns to input mode after deleting the line", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.executeScript(`
        const text = document.querySelectorAll("#rich p")[1].firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("V").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys("d").perform()
    await driver.sleep(300)
    await driver.executeScript(`
        const text = document.querySelector("#rich p").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("h").perform()
    await driver.sleep(120)
    expect(await caret(driver)).toEqual(["alpha", 1])
    expect(await driver.executeScript<string>('return [...document.querySelectorAll("#rich p")].map(p => p.textContent).join()')).toBe("alpha")
})
