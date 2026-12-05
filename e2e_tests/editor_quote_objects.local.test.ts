import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// i' and a' select inside or around a single-quoted string, with
// Jira-style curly ‘’ as their open and close, and i`/a` do the same for
// backticks, which have no curly variants. Escaped quotes never pair.

const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    const markup = request.url === "/rich"
        ? '<div contenteditable="true" id="editor"><p>keep \'old\' tail</p><p>say <strong>\'bold </strong><em>and italic\'</em> done</p><p>code `x = 1` here</p><p>say ‘curly single’ done</p><p>see <code id="cs">let x = 1</code> now</p><p>adf <span class="code" spellcheck="false" id="csa">let y = 2</span> end</p></div>'
        : '<textarea id="editor"></textarea>'
    response.end(`<!doctype html>${markup}`)
})
beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
})
afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})
afterEach(quitDrivers)

async function openEditor(driver: Driver, path: string) {
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "v", "mode editorvisual")
            await tri.config.set("inputmaps", "c", "text.operator_start c")
            await tri.config.set("inputmaps", "d", "text.operator_start d")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/${path}`)
    await driver.findElement(By.id("editor")).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

const selectedText = (driver: Driver) => driver.executeScript<string>(
    'return document.getSelection().toString()')

test("vi' selects inside a single-quoted string in rich text", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.querySelector("#editor p").firstChild
        document.getSelection().setBaseAndExtent(text, 7, text, 7)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("old")
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("a", "'").perform()
    expect(await selectedText(driver)).toBe("'old'")
})

test("vi' spans inline formatting", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    const html = await driver.executeScript<string>(`
        const editor = document.getElementById("editor")
        const text = editor.querySelector("em").firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return editor.innerHTML
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("bold and italic")
    expect(await driver.executeScript<string>('return document.getElementById("editor").innerHTML')).toBe(html)
})

test("ci' changes the quoted contents and keeps the quotes", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.querySelector("#editor p").firstChild
        document.getSelection().setBaseAndExtent(text, 7, text, 7)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("i", "'").perform()
    await driver.sleep(150)
    await driver.actions().sendKeys("n", "e", "w").perform()
    await driver.sleep(150)
    expect(await driver.executeScript<string>('return document.getElementById("editor").innerHTML'))
        .toContain("<p>keep 'new' tail</p>")
})

test("da' deletes the quotes with their contents", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    const value = "a 'quoted' b"
    await driver.executeScript(`
        const editor = document.getElementById("editor")
        editor.value = ${JSON.stringify(value)}
        editor.setSelectionRange(4, 4)
        return true
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a", "'").perform()
    await driver.sleep(200)
    expect(await driver.findElement(By.id("editor")).getAttribute("value")).toBe("a  b")
})

test("vi` selects inside backticks", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = [...document.querySelectorAll("#editor p")][2].firstChild
        document.getSelection().setBaseAndExtent(text, 6, text, 6)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("x = 1")
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("a", "`").perform()
    expect(await selectedText(driver)).toBe("`x = 1`")
})

test("i' finds Jira-style curly single quotes", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = [...document.querySelectorAll("#editor p")][3].firstChild
        document.getSelection().setBaseAndExtent(text, 6, text, 6)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("curly single")
})

test("i' ignores escaped single quotes", async () => {
    const driver = await getDriver()
    await openEditor(driver, "plain")
    const value = "'one \\'two\\' three'"
    await driver.executeScript(`
        const editor = document.getElementById("editor")
        editor.value = ${JSON.stringify(value)}
        editor.setSelectionRange(3, 3)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("one \\'two\\' three")
})

test("i` selects the contents of a code span Jira made from backticks", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const code = document.getElementById("cs")
        const text = code.firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("let x = 1")
    expect(await driver.executeScript<boolean>(`
        const code = document.getElementById("cs")
        const range = document.getSelection().getRangeAt(0)
        return code.contains(range.startContainer) && code.contains(range.endContainer)
    `)).toBe(true)
})

test("a` selects the code span element, its delimiters having become it", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const code = document.getElementById("cs")
        const text = code.firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("a", "`").perform()
    expect(await driver.executeScript<[string, number, number]>(`
        const code = document.getElementById("cs")
        const range = document.getSelection().getRangeAt(0)
        return [
            range.startContainer.nodeName,
            range.startOffset,
            range.endOffset,
        ]
    `)).toEqual(["P", 1, 2])
})

test("ci` replaces a code span's contents; the format survives where the page keeps it", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const code = document.getElementById("cs")
        const text = code.firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("i", "`").perform()
    await driver.sleep(150)
    await driver.actions().sendKeys("N", "E", "W").perform()
    await driver.sleep(150)
    const html = await driver.executeScript<string>('return document.getElementById("editor").innerHTML')
    expect(html).toContain("see NEW")
    expect(html).not.toContain("let x = 1")
    // The code FORMAT itself is kept by the page's editor: validated
    // against real ProseMirror, whose model retains the code mark.
    // The plain fixture has no editor, so Firefox's native deletion
    // drops the emptied element.
})

test("da` removes the whole code span", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const code = document.getElementById("cs")
        const text = code.firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return true
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a", "`").perform()
    await driver.sleep(200)
    // Firefox's native fallback keeps the surrounding space as &nbsp;.
    expect(await driver.executeScript<string>('return document.getElementById("editor").innerHTML'))
        .toContain("<p>see &nbsp;now</p>")
})

test("i` still finds the code span from directly after it", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const code = document.getElementById("cs")
        document.getSelection().setBaseAndExtent(code.parentNode, 2, code.parentNode, 2)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("let x = 1")
})

test("i` finds the code span from directly after it, caret in the next text", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const code = document.getElementById("cs")
        const after = code.nextSibling
        document.getSelection().setBaseAndExtent(after, 0, after, 0)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("let x = 1")
})

test("i` finds the code span from directly before it, caret in the previous text", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const code = document.getElementById("cs")
        const before = code.previousSibling
        document.getSelection().setBaseAndExtent(before, before.length, before, before.length)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("let x = 1")
})

test("i' jumps to the first quoted string later on the caret's line", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const text = document.querySelector("#editor p").firstChild
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("old")
})

test("i` jumps to the first code span later on the caret's line", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const paragraph = [...document.querySelectorAll("#editor p")][4]
        const text = paragraph.firstChild
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("let x = 1")
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("a", "`").perform()
    expect(await driver.executeScript<[string, number, number]>(`
        const code = document.getElementById("cs")
        const range = document.getSelection().getRangeAt(0)
        return [range.startContainer.nodeName, range.startOffset, range.endOffset]
    `)).toEqual(["P", 1, 2])
})

test("i` and a` take Atlassian's span.code, the markup Jira really renders", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const span = document.getElementById("csa")
        const text = span.firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("let y = 2")
    expect(await driver.executeScript<boolean>(`
        const span = document.getElementById("csa")
        const range = document.getSelection().getRangeAt(0)
        return span.contains(range.startContainer) && span.contains(range.endContainer)
    `)).toBe(true)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("a", "`").perform()
    expect(await driver.executeScript<[string, number, number]>(`
        const span = document.getElementById("csa")
        const range = document.getSelection().getRangeAt(0)
        return [
            range.startContainer.nodeName,
            range.startOffset,
            range.endOffset,
        ]
    `)).toEqual(["P", 1, 2])
})

test("ci` changes the contents of Jira's span.code", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const span = document.getElementById("csa")
        const text = span.firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return true
    `)
    await driver.actions().sendKeys("c").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("i", "`").perform()
    await driver.sleep(150)
    await driver.actions().sendKeys("N", "E", "W").perform()
    await driver.sleep(150)
    const html = await driver.executeScript<string>('return document.getElementById("editor").innerHTML')
    expect(html).toContain("adf NEW")
    expect(html).not.toContain("let y = 2")
    // Whether the span's code formatting survives the replacement is
    // the page's own doing: real Jira keeps the code mark. The plain
    // fixture has no editor, so Firefox's native deletion may drop the
    // emptied span, as it drops an emptied <code>.
})

test("da` removes the whole span.code", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const span = document.getElementById("csa")
        const text = span.firstChild
        document.getSelection().setBaseAndExtent(text, 4, text, 4)
        return true
    `)
    await driver.actions().sendKeys("d").perform()
    await driver.sleep(60)
    await driver.actions().sendKeys("a", "`").perform()
    await driver.sleep(200)
    const html = await driver.executeScript<string>('return document.getElementById("editor").innerHTML')
    expect(html).not.toContain("let y = 2")
    expect(html).not.toContain('class="code"')
})

test("i` jumps to Jira's span.code later on the caret's line", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const span = document.getElementById("csa")
        const text = span.parentNode.firstChild
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("let y = 2")
})

test("a literal backtick pair on the line beats a code span further along", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const paragraph = document.getElementById("editor")
        const backtick = String.fromCharCode(96)
        paragraph.insertAdjacentHTML("beforeend",
            "<p id='mixed'>tick " + backtick + "lit" + backtick +
            " mid <code id='cs2'>code</code> end</p>")
        const text = document.getElementById("mixed").firstChild
        document.getSelection().setBaseAndExtent(text, 0, text, 0)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "`").perform()
    expect(await selectedText(driver)).toBe("lit")
})

test("i\" finds a pair whose opener Jira smartened into a close-shaped quote", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const paragraph = document.getElementById("editor")
        paragraph.insertAdjacentHTML("beforeend",
            "<p id='misdirected'>i\u201Dabc\u201D rest</p>")
        const text = document.getElementById("misdirected").firstChild
        document.getSelection().setBaseAndExtent(text, 3, text, 3)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", '"').perform()
    expect(await selectedText(driver)).toBe("abc")
})

test("i' finds a pair whose opener Jira smartened into a close-shaped quote", async () => {
    const driver = await getDriver()
    await openEditor(driver, "rich")
    await driver.executeScript(`
        const paragraph = document.getElementById("editor")
        paragraph.insertAdjacentHTML("beforeend",
            "<p id='misdirected-single'>x\u2019abc\u2019 rest</p>")
        const text = document.getElementById("misdirected-single").firstChild
        document.getSelection().setBaseAndExtent(text, 3, text, 3)
        return true
    `)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("i", "'").perform()
    expect(await selectedText(driver)).toBe("abc")
})
