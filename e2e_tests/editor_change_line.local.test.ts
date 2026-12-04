import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// cc changes the caret's line: the line's content is emptied for
// replacement and insert mode takes over, without leaving the user stuck
// in the operator mode (the second c used to be unmapped and stranded
// every key press until Escape).

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html")
    response.end('<!doctype html><div contenteditable="true" id="rich"><p>alpha</p><p><br></p><p>omega</p></div><textarea id="plain"></textarea>')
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
            await tri.config.set("inputmaps", "c", "text.operator_start c")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id(id)).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

test("cc empties the line and enters insert mode for its replacement", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.querySelector("#rich p").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string[]>('return [...document.querySelectorAll("#rich p")].map(p => p.textContent)'))
        .toEqual(["", "", "omega"])
    await driver.actions().sendKeys("N", "E", "W").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string[]>('return [...document.querySelectorAll("#rich p")].map(p => p.textContent)'))
        .toEqual(["NEW", "", "omega"])
})

test("cc on an empty line enters insert mode and keeps the line's break", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const empty = document.querySelectorAll("#rich p")[1]
        document.getSelection().setBaseAndExtent(empty, 0, empty, 0)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(150)
    await driver.actions().sendKeys("X").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string[]>('return [...document.querySelectorAll("#rich p")].map(p => p.textContent)'))
        .toEqual(["alpha", "X", "omega"])
})

test("cc empties a textarea line and enters insert mode", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    await driver.executeScript(`
        const plain = document.getElementById("plain")
        plain.value = "alpha\\nbeta\\ngamma"
        plain.setSelectionRange(7, 7)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return document.getElementById("plain").value')).toBe("alpha\n\ngamma")
    await driver.actions().sendKeys("N", "E", "W").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return document.getElementById("plain").value')).toBe("alpha\nNEW\ngamma")
})
