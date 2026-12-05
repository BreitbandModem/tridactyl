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
// The input handler models a page that re-renders a programmatic
// deletion (x, D and C delete without a keydown) and resets the caret
// to the block start; keepChangeCaret must restore it.

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    response.end(`<!doctype html>
        <div contenteditable="true" id="editor">
            <p>ab<code>one</code>cd<code>two</code>ef</p>
            <p>solo<code>mid</code>tail</p>
        </div>
        <div contenteditable="true" id="sections"><p>first</p><p>second</p><p>third</p></div>
        <textarea id="plain"></textarea>
        <script>
        const editor = document.getElementById("editor")
        function caretBlock() {
            const selection = document.getSelection()
            const focus = selection.focusNode
            return focus &&
                (focus.nodeType === 3 ? focus.parentElement : focus).closest("p")
        }
        function dropEmptyCodes() {
            for (const code of [...editor.querySelectorAll("code")])
                if (!code.textContent.length) code.remove()
        }
        function blockStart() {
            const block = caretBlock()
            if (!block) return
            const selection = document.getSelection()
            const text = [...block.childNodes].find(node => node.nodeType === 3)
            if (text) selection.setBaseAndExtent(text, 0, text, 0)
            else {
                const range = document.createRange()
                range.setStart(block, 0)
                selection.removeAllRanges()
                selection.addRange(range)
            }
        }
        editor.addEventListener("keydown", event => {
            if (event.key !== "Backspace") return
            const selection = document.getSelection()
            if (selection.isCollapsed || !selection.rangeCount) return
            const block = caretBlock()
            if (!block) return
            event.preventDefault()
            selection.getRangeAt(0).deleteContents()
            dropEmptyCodes()
            block.normalize()
            const text = [...block.childNodes].find(node => node.nodeType === 3)
            if (text) selection.setBaseAndExtent(text, text.length, text, text.length)
        })
        editor.addEventListener("input", event => {
            // A deletion done through insertText arrives without data.
            if (event.inputType !== "insertText" || (event.data ?? "") !== "") return
            dropEmptyCodes()
            for (const block of editor.querySelectorAll("p")) block.normalize()
            blockStart()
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

async function openEditor(driver: Driver, id = "editor") {
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "v", "mode editorvisual")
            await tri.config.set("inputmaps", "c", "text.operator_start c")
            await tri.config.set("inputmaps", "d", "text.operator_start d")
            await tri.config.set("inputmaps", "i", "mode insert")
            await tri.config.set("inputmaps", "x", "text.delete_under_caret")
            await tri.config.set("inputmaps", "D", "text.delete_to_line_end")
            await tri.config.set("inputmaps", "C", "composite text.delete_to_line_end ; mode insert")
            await tri.config.set("inputmodeblockunmapped", "true")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id(id)).click()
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

test("D keeps the caret at the deletion start when the page resets it", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.executeScript(`
        const text = document.querySelector("#editor p").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("D").perform()
    await driver.sleep(250)
    // The page's input handler dropped the caret at the block start.
    expect(await caretIn(driver)).toEqual(["ab", 2])
    await driver.actions().sendKeys("i").perform()
    await driver.actions().sendKeys("X").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return document.querySelector("#editor p").outerHTML'))
        .toBe("<p>abX</p>")
})

test("C keeps the caret at the deletion start for the replacement", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.executeScript(`
        const text = document.querySelector("#editor p").firstChild
        document.getSelection().setBaseAndExtent(text, 2, text, 2)
        return true
    `)
    await driver.actions().sendKeys("C").perform()
    await driver.sleep(250)
    expect(await caretIn(driver)).toEqual(["ab", 2])
    await driver.actions().sendKeys("N", "E", "W").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return document.querySelector("#editor p").outerHTML'))
        .toBe("<p>abNEW</p>")
})

test("x keeps the caret on the character that follows when the page resets it", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.executeScript(`
        const code = document.querySelector("#editor code").firstChild
        document.getSelection().setBaseAndExtent(code, 0, code, 0)
        return true
    `)
    await driver.actions().sendKeys("x").perform()
    await driver.sleep(250)
    // "o" of "one" is gone; the caret stays before "n", in the span.
    expect(await caretIn(driver)).toEqual(["ne", 0])
    await driver.actions().sendKeys("i").perform()
    await driver.actions().sendKeys("X").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return document.querySelector("#editor p").outerHTML'))
        .toBe("<p>ab<code>Xne</code>cd<code>two</code>ef</p>")
})

test("dd leaves the caret at the start of the following line", async () => {
    const driver = await getDriver()
    await openEditor(driver, "sections")
    await driver.executeScript(`
        const text = [...document.querySelectorAll("#sections p")][1].firstChild
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
        return true
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.actions().sendKeys("d").perform()
    await driver.sleep(250)
    expect(await driver.executeScript<string>('return document.getElementById("sections").innerHTML'))
        .toBe("<p>first</p><p>third</p>")
    expect(await caretIn(driver)).toEqual(["third", 0])
})
