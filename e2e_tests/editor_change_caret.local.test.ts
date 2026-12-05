import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// An editor whose Backspace handler behaves like Slack's: it deletes
// through its own model, then drops the emptied code span, merges the
// neighbors and lands the caret at the END of that merged run - the
// end of the line for a single span, just before the next span for
// two. Vim's c instead leaves the caret where the changed text began.

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    response.end(`<!doctype html>
        <div contenteditable="true" id="editor">
            <p>ab<code>one</code>cd<code>two</code>ef</p>
            <p>solo<code>mid</code>tail</p>
        </div>
        <textarea id="plain"></textarea>
        <script>
        document.getElementById("editor").addEventListener("keydown", event => {
            if (event.key !== "Backspace") return
            const selection = document.getSelection()
            if (selection.isCollapsed || !selection.rangeCount) return
            const focus = selection.focusNode
            const block = focus &&
                (focus.nodeType === 3 ? focus.parentElement : focus).closest("p")
            if (!block) return
            event.preventDefault()
            selection.getRangeAt(0).deleteContents()
            const editor = document.getElementById("editor")
            for (const code of [...editor.querySelectorAll("code")])
                if (!code.textContent.length) code.remove()
            block.normalize()
            const text = [...block.childNodes].find(node => node.nodeType === 3)
            if (text) selection.setBaseAndExtent(text, text.length, text, text.length)
        })
        </script>`)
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
            await tri.config.set("inputmaps", "v", "mode editorvisual")
            await tri.config.set("inputmaps", "c", "text.operator_start c")
            await tri.config.set("inputmodeblockunmapped", "true")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id("editor")).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

const caretIn = (driver: Driver) => driver.executeScript<[string, number]>(`
    const selection = document.getSelection()
    const node = selection.anchorNode
    return [node ? node.textContent : null, selection.anchorOffset]
`)

test("ci\` puts the caret at the change start between two code spans", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.executeScript(`
        const text = document.querySelector("#editor p").firstChild
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("i", "`").perform()
    await driver.sleep(250)
    // The page's own handler left the caret after the merged run -
    // just before the second code span; Vim's change start is where
    // the first span's text began.
    expect(await caretIn(driver)).toEqual(["abcd", 2])
    await driver.actions().sendKeys("X").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return document.querySelector("#editor p").outerHTML'))
        .toBe("<p>abXcd<code>two</code>ef</p>")
})

test("ci\` puts the caret at the change start before the line's end", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.executeScript(`
        const paragraph = [...document.querySelectorAll("#editor p")][1]
        const text = paragraph.firstChild
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("i", "`").perform()
    await driver.sleep(250)
    // The page's own handler left the caret at the end of the line.
    expect(await caretIn(driver)).toEqual(["solotail", 4])
    await driver.actions().sendKeys("Y").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return [...document.querySelectorAll("#editor p")][1].outerHTML'))
        .toBe("<p>soloYtail</p>")
})

test("visual c keeps the caret at the selection's start", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.executeScript(`
        const text = document.querySelector("#editor p").firstChild
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("l", "l", "l", "l", "l").perform()
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(250)
    // The selection covered "ab" and the first span's text; the page
    // merged what was left and put the caret after it.
    expect(await caretIn(driver)).toEqual(["cd", 0])
    await driver.actions().sendKeys("X").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return document.querySelector("#editor p").outerHTML'))
        .toBe("<p>Xcd<code>two</code>ef</p>")
})
