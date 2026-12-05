import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

test("h/l keep rich text intact without rescanning the editor on each key", async () => {
    const markup = Array.from({ length: 200 }, (_, i) => `<span>word${i} </span>`).join("")
    const server = createServer((_request, response) => {
        response.setHeader("Content-Type", "text/html")
        response.end(`<div id="editor" contenteditable="true">${markup}</div>`)
    })
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    try {
        const driver: Driver = await getDriver()
        await driver.executeScript(`
            return (async () => {
                await tri.config.set("imaps", "<F8>", "mode input")
                await tri.config.set("inputmaps", "h", "text.vim_backward_char")
                await tri.config.set("inputmaps", "l", "text.vim_forward_char")
            })()
        `)
        await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
        await driver.findElement(By.id("editor")).click()
        await driver.actions().sendKeys(Key.F8).perform()
        await driver.executeScript(`
            const editor = document.getElementById("editor")
            const text = editor.lastElementChild.firstChild
            document.getSelection().setBaseAndExtent(text, 3, text, 3)
        `)
        const start = Date.now()
        await driver.actions().sendKeys("hhhhhhllllll").perform()
        expect(Date.now() - start).toBeLessThan(3000)
        expect(await driver.executeScript<[string, number]>(`
            const selection = document.getSelection()
            return [selection.anchorNode.textContent, selection.anchorOffset]
        `)).toEqual(["word199 ", 3])
        expect(await driver.executeScript<string>('return document.getElementById("editor").innerHTML')).toBe(markup)
    } finally {
        await quitDrivers()
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
})
