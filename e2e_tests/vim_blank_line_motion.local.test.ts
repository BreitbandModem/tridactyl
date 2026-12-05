import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

test("j crosses an empty rich-text line and k returns to it", async () => {
    const server = createServer((_request, response) => {
        response.setHeader("Content-Type", "text/html")
        response.end('<!doctype html><div contenteditable="true" id="editor"><div>alpha</div><div><br></div><div>charlie</div></div>')
    })
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    try {
        const driver: Driver = await getDriver()
        await driver.executeScript(`
            return (async () => {
                await tri.config.set("imaps", "<F8>", "mode input")
                await tri.config.set("inputmaps", "j", "text.vim_next_line")
                await tri.config.set("inputmaps", "k", "text.vim_previous_line")
            })()
        `)
        await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
        await driver.findElement(By.id("editor")).click()
        await driver.actions().sendKeys(Key.F8).perform()
        const html = await driver.executeScript<string>(`
            const editor = document.getElementById("editor")
            const first = editor.firstElementChild.firstChild
            document.getSelection().setBaseAndExtent(first, 0, first, 0)
            return editor.innerHTML
        `)
        const caret = () => driver.executeScript<[string, number]>(`
            const selection = document.getSelection()
            const node = selection.anchorNode
            return [node.textContent, selection.anchorOffset]
        `)
        await driver.actions().sendKeys("j").perform()
        expect(await caret()).toEqual(["", 0])
        await driver.actions().sendKeys("j").perform()
        expect(await caret()).toEqual(["charlie", 0])
        await driver.actions().sendKeys("k").perform()
        expect(await caret()).toEqual(["", 0])
        expect(await driver.executeScript<string>('return document.getElementById("editor").innerHTML')).toBe(html)
    } finally {
        await quitDrivers()
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
})
