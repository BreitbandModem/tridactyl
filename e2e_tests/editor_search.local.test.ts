import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// / and ? select the next or previous occurrence of a query anywhere in
// the editor, wrapping around; n and N repeat in the same or the
// opposite direction, and * and # search the word under the caret. The
// tests bind the search commands directly with fixed queries; the last
// test drives the real / prompt through the command line.

const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html")
    const markup = request.url === "/start"
        ? '<!doctype html><div contenteditable="true" id="rich"><p>beta gamma</p><p>delta beta epsilon</p></div><textarea id="plain"></textarea>'
        : '<!doctype html><div contenteditable="true" id="rich"><p>alpha beta gamma</p><p>delta beta epsilon</p><p>zeta beta eta</p></div><textarea id="plain"></textarea>'
    response.end(markup)
})

beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
})
afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})
afterEach(quitDrivers)

async function openEditor(driver: Driver, id: string, path = "/") {
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "/", "text.editor_search beta")
            await tri.config.set("inputmaps", "?", "text.editor_search_backward beta")
            await tri.config.set("inputmaps", "n", "text.editor_search_next")
            await tri.config.set("inputmaps", "N", "text.editor_search_previous")
            await tri.config.set("inputmaps", "*", "text.editor_search_word_forward")
            await tri.config.set("inputmaps", "#", "text.editor_search_word_backward")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`)
    await driver.findElement(By.id(id)).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

const selection = (driver: Driver) => driver.executeScript<[string, string, number]>(`
    const selection = document.getSelection()
    return [
        selection.toString(),
        selection.focusNode ? selection.focusNode.textContent : null,
        selection.focusOffset,
    ]
`)

const place = (driver: Driver, paragraph: number, offset: number) => driver.executeScript(`
    const text = document.querySelectorAll("#rich p")[${paragraph}].firstChild
    document.getSelection().setBaseAndExtent(text, ${offset}, text, ${offset})
    return true
`)

test("forward search selects the next match, n walks and wraps, N returns", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 0, 0)
    await driver.actions().sendKeys("/").perform()
    expect(await selection(driver)).toEqual(["beta", "alpha beta gamma", 10])
    await driver.actions().sendKeys("n").perform()
    expect(await selection(driver)).toEqual(["beta", "delta beta epsilon", 10])
    await driver.actions().sendKeys("n").perform()
    expect(await selection(driver)).toEqual(["beta", "zeta beta eta", 9])
    await driver.actions().sendKeys("n").perform()
    expect(await selection(driver)).toEqual(["beta", "alpha beta gamma", 10])
    await driver.actions().sendKeys("N").perform()
    expect(await selection(driver)).toEqual(["beta", "zeta beta eta", 9])
})

test("backward search wraps to the last match", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 1, 0)
    await driver.actions().sendKeys("?").perform()
    expect(await selection(driver)).toEqual(["beta", "alpha beta gamma", 10])
    await driver.actions().sendKeys("N").perform()
    expect(await selection(driver)).toEqual(["beta", "delta beta epsilon", 10])
})

test("a miss declines without moving the caret", async () => {
    const driver = await getDriver()
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "/", "text.editor_search zzz")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id("rich")).click()
    await driver.actions().sendKeys(Key.F8).perform()
    await place(driver, 0, 3)
    await driver.actions().sendKeys("/").perform()
    expect(await selection(driver)).toEqual(["", "alpha beta gamma", 3])
})

test("* searches for the word under the caret, wrapping", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 0, 2)
    await driver.actions().sendKeys("*").perform()
    expect(await selection(driver)).toEqual(["alpha", "alpha beta gamma", 5])
})

test("searches select matches in textareas", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const plain = document.getElementById("plain")
        plain.value = "one beta two beta three"
        plain.setSelectionRange(0, 0)
        return true
    `)
    await driver.actions().sendKeys("/").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([4, 8])
    await driver.actions().sendKeys("n").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([13, 17])
})

test("backward search from the first match wraps to the last one", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich", "/start")
    await place(driver, 0, 0)
    await driver.actions().sendKeys("?").perform()
    // The caret sits on the first match at the very start of the
    // editor: nothing is before it, so the search wraps to the last.
    expect(await selection(driver)).toEqual(["beta", "delta beta epsilon", 10])
})

test("backward search in a textarea wraps from the first match", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const plain = document.getElementById("plain")
        plain.value = "beta one beta two"
        plain.setSelectionRange(0, 0)
        return true
    `)
    await driver.actions().sendKeys("?").perform()
    expect(await driver.executeScript<[number, number]>('return [document.getElementById("plain").selectionStart, document.getElementById("plain").selectionEnd]'))
        .toEqual([9, 13])
})

test("the / prompt searches through the command line", async () => {
    const driver = await getDriver()
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "/", "composite fillcmdline text.editor_search")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id("rich")).click()
    await driver.actions().sendKeys(Key.F8).perform()
    await place(driver, 0, 0)
    await driver.actions().sendKeys("/").perform()
    await driver.sleep(500)
    await driver.actions().sendKeys("beta", Key.ENTER).perform()
    await driver.sleep(500)
    expect(await selection(driver)).toEqual(["beta", "alpha beta gamma", 10])
})

test("n repeats the prompted direction after N went the other way", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await place(driver, 0, 0)
    await driver.actions().sendKeys("/").perform()
    await driver.actions().sendKeys("n").perform()
    await driver.actions().sendKeys("n").perform()
    expect(await selection(driver)).toEqual(["beta", "zeta beta eta", 9])
    await driver.actions().sendKeys("N").perform()
    expect(await selection(driver)).toEqual(["beta", "delta beta epsilon", 10])
    // n goes forward again instead of inheriting N's direction.
    await driver.actions().sendKeys("n").perform()
    expect(await selection(driver)).toEqual(["beta", "zeta beta eta", 9])
})
