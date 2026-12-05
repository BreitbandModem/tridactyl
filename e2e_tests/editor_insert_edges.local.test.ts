import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

const zwsp = "​"

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    response.end(`<!doctype html>
        <textarea id="plain"></textarea>
        <div contenteditable="true" id="rich"></div>`)
})
beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
})
afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})
afterEach(quitDrivers)

async function open(driver: Driver, id: string) {
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("imaps", "<Escape>", "mode input")
            await tri.config.set("inputmaps", "I", "composite text.vim_motion line_first_nonblank ; mode insert")
            await tri.config.set("inputmaps", "A", "composite text.vim_motion line_end ; mode insert")
            await tri.config.set("inputmodeblockunmapped", "true")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id(id)).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

test("I inserts at the first non-blank and A appends at line end in textareas", async () => {
    const driver = await getDriver()
    await open(driver, "plain")
    await driver.executeScript(`
        const editor = document.getElementById("plain")
        editor.value = "  hello world"
        editor.setSelectionRange(8, 8)
    `)
    await driver.actions().sendKeys("I").perform()
    await driver.actions().sendKeys("XY").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("  XYhello world")

    await driver.actions().sendKeys(Key.ESCAPE).perform()
    await driver.executeScript('document.getElementById("plain").setSelectionRange(3, 3)')
    await driver.actions().sendKeys("A").perform()
    await driver.actions().sendKeys("Z").perform()
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("  XYhello worldZ")
})

test("I inserts at the line start and A appends before trailing breaks in rich text", async () => {
    const driver = await getDriver()
    await open(driver, "rich")
    await driver.executeScript(`
        const editor = document.getElementById("rich")
        editor.innerHTML = '<p>para text</p><p>Board with data<br><br class="ProseMirror-trailingBreak">${zwsp}</p>'
        const text = editor.querySelector("p").firstChild
        document.getSelection().setBaseAndExtent(text, 5, text, 5)
    `)
    await driver.actions().sendKeys("I").perform()
    // Give the composite's async mode switch time to apply, as human typing would.
    await driver.sleep(200)
    await driver.actions().sendKeys("Q").perform()
    expect(await driver.executeScript<string>('return document.querySelectorAll("#rich p")[0].textContent'))
        .toBe("Qpara text")

    await driver.actions().sendKeys(Key.ESCAPE).perform()
    await driver.sleep(300)
    await driver.executeScript(`
        const text = document.querySelectorAll("#rich p")[1].firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
    `)
    await driver.actions().sendKeys("A").perform()
    // Give the composite's async mode switch time to apply, as human typing would.
    await driver.sleep(200)
    await driver.actions().sendKeys("!").perform()
    expect(await driver.executeScript<string>('return document.querySelectorAll("#rich p")[1].innerHTML'))
        .toBe(`Board with data!<br><br class="ProseMirror-trailingBreak">${zwsp}`)
})
