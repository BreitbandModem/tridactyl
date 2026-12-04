import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

test("kill_word preserves markup around the word in a rich-text field", async () => {
    const server = createServer((_request, response) => {
        response.setHeader("Content-Type", "text/html")
        response.end('<!doctype html><div contenteditable="true" id="editor"><strong>bold </strong>word<em> italic</em></div>')
    })
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    try {
        const driver: Driver = await getDriver()
        await driver.executeScript('return tri.config.set("imaps", "<F9>", "text.kill_word")')
        await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
        await driver.findElement(By.id("editor")).click()
        await driver.executeScript(`
            const editor = document.getElementById("editor")
            const word = editor.childNodes[1]
            editor.focus()
            document.getSelection().setBaseAndExtent(word, 0, word, 0)
        `)
        await driver.actions().sendKeys(Key.F9).perform()
        await driver.wait(async () =>
            !(await driver.executeScript<string>(
                'return document.getElementById("editor").textContent',
            )).includes("word"), 5000)
        expect(await driver.executeScript<string>(
            'return document.querySelector("#editor strong").textContent',
        )).toBe("bold ")
        expect(await driver.executeScript<string>(
            'return document.querySelector("#editor em")?.textContent || null',
        )).toBe(" italic")
        expect(await driver.executeScript<boolean>(
            'return document.execCommand("undo")',
        )).toBe(true)
        await driver.wait(async () =>
            (await driver.executeScript<string>(
                'return document.getElementById("editor").textContent',
            )) === "bold word italic", 5000)
        expect(await driver.executeScript<string>(
            'return document.querySelector("#editor em")?.textContent || null',
        )).toBe(" italic")
    } finally {
        await quitDrivers()
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
})
