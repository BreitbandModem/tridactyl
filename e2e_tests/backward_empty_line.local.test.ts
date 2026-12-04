import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

test("backward_kill_word does not edit an empty rich-text line", async () => {
    const server = createServer((_request, response) => {
        response.setHeader("Content-Type", "text/html")
        response.end('<!doctype html><div contenteditable="true" id="editor"><div>alpha</div><div><br></div></div>')
    })
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    try {
        const driver: Driver = await getDriver()
        await driver.executeScript('return tri.config.set("imaps", "<F9>", "text.backward_kill_word")')
        await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
        await driver.findElement(By.id("editor")).click()
        const before = await driver.executeScript<string>(`
            const editor = document.getElementById("editor")
            const emptyLine = editor.lastElementChild
            editor.focus()
            document.getSelection().setBaseAndExtent(emptyLine, 0, emptyLine, 0)
            return editor.innerHTML
        `)
        await driver.actions().sendKeys(Key.F9).perform()
        expect(await driver.executeScript<string>(
            'return document.getElementById("editor").innerHTML',
        )).toBe(before)
    } finally {
        await quitDrivers()
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
})
