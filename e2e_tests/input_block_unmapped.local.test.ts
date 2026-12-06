import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html")
    response.end('<!doctype html><textarea id="editor"></textarea>')
})

beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
})
afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})
afterEach(quitDrivers)

async function openInput(driver: Driver, blockUnmapped: boolean) {
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("inputmodeblockunmapped", "${blockUnmapped}")
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "i", "mode insert")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id("editor")).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

test("input mode blocks unbound characters when enabled but keeps mapped i", async () => {
    const driver = await getDriver()
    await openInput(driver, true)
    await driver.actions().sendKeys("x").perform()
    expect(await driver.findElement(By.id("editor")).getAttribute("value")).toBe("")
    await driver.executeScript(`
        const editor = document.getElementById("editor")
        editor.value = "abc"
        editor.setSelectionRange(3, 3)
    `)
    await driver.actions().sendKeys(Key.BACK_SPACE, Key.ENTER).perform()
    expect(await driver.findElement(By.id("editor")).getAttribute("value")).toBe("abc")
    await driver.actions().sendKeys("i").perform()
    await driver.actions().sendKeys("y").perform()
    expect(await driver.findElement(By.id("editor")).getAttribute("value")).toBe("abcy")
})

test("input mode still permits unbound characters when disabled", async () => {
    const driver = await getDriver()
    await openInput(driver, false)
    await driver.actions().sendKeys("x").perform()
    expect(await driver.findElement(By.id("editor")).getAttribute("value")).toBe("x")
})
