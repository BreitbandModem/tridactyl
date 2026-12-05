import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// >> and << change the nesting of the list item under the caret by
// giving the page its own Tab / Shift-Tab, as Jira does interactively;
// outside lists they decline. The fake page below nests list items the
// way a real editor would, and counts the keys it receives.

const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html")
    response.end(`<!doctype html>
        <div contenteditable="true" id="rich"><p>plain paragraph</p><ul id="list"><li id="one">alpha</li><li id="two">beta</li></ul></div>
        <textarea id="plain"></textarea>
        <script>
            window.tabCount = 0
            document.getElementById("rich").addEventListener("keydown", event => {
                if (event.key !== "Tab") return
                const selection = document.getSelection()
                const element = selection.focusNode.nodeType === 1
                    ? selection.focusNode : selection.focusNode.parentElement
                const item = element && element.closest("li")
                if (!item) return
                event.preventDefault()
                window.tabCount++
                // Real editors keep their caret across the move; so does
                // this fake, or the next key would find no selection.
                const point = [selection.focusNode, selection.focusOffset]
                if (event.shiftKey) {
                    const outer = item.parentElement.closest("li")
                    if (outer) {
                        const wrapper = item.parentElement
                        outer.after(item)
                        if (!wrapper.firstChild) wrapper.remove()
                    }
                } else {
                    const previous = item.previousElementSibling
                    if (previous && previous.tagName === "LI") {
                        let sublist = previous.querySelector("ul")
                        if (!sublist) {
                            sublist = document.createElement("ul")
                            previous.appendChild(sublist)
                        }
                        sublist.appendChild(item)
                    }
                }
                selection.setBaseAndExtent(point[0], point[1], point[0], point[1])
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
            await tri.config.set("inputmaps", ">>", "text.editor_indent")
            await tri.config.set("inputmaps", "<<", "text.editor_outdent")
            await tri.config.set("inputmaps", "V", "text.visual_line_start")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await driver.findElement(By.id("rich")).click()
    await driver.actions().sendKeys(Key.F8).perform()
}

const place = (driver: Driver, id: string, offset: number) => driver.executeScript(`
    const text = document.getElementById(${JSON.stringify(id)}).firstChild
    document.getSelection().setBaseAndExtent(text, ${offset}, text, ${offset})
    return true
`)

const nesting = (driver: Driver) => driver.executeScript<[string, number]>(`
    return [
        document.getElementById("list").innerHTML,
        window.tabCount,
    ]
`)

test(">> nests the list item under the caret through the page's Tab", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "two", 1)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(200)
    expect(await nesting(driver)).toEqual(['<li id="one">alpha<ul><li id="two">beta</li></ul></li>', 1])
})

test("<< lifts a nested item back out", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "two", 1)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(200)
    await driver.actions().sendKeys("<").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys("<").perform()
    await driver.sleep(200)
    expect(await nesting(driver)).toEqual(['<li id="one">alpha</li><li id="two">beta</li>', 2])
})

test(">> declines in a paragraph without giving the page a Tab", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    const text = await driver.executeScript<HTMLElement>(`
        const paragraph = document.querySelector("#rich p")
        const node = paragraph.firstChild
        document.getSelection().setBaseAndExtent(node, 3, node, 3)
        return paragraph.textContent
    `)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(200)
    expect(await nesting(driver)).toEqual(['<li id="one">alpha</li><li id="two">beta</li>', 0])
    expect(text).toBe("plain paragraph")
})

test("visual line > indents the first selected line", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "two", 1)
    await driver.actions().sendKeys("V").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(300)
    expect(await nesting(driver)).toEqual(['<li id="one">alpha<ul><li id="two">beta</li></ul></li>', 1])
})

test("visual line > takes the topmost selected line, not the anchor", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await place(driver, "two", 1)
    await driver.actions().sendKeys("V").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys("k").perform()
    await driver.sleep(120)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(300)
    // The selection reaches from the anchor on "two" up to "one": the
    // page's Tab goes to the topmost line, the item with nothing
    // before it, and the anchor line stays where it is.
    expect(await nesting(driver)).toEqual(['<li id="one">alpha</li><li id="two">beta</li>', 1])
})

test(">> declines in a textarea", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await driver.findElement(By.id("plain")).click()
    await driver.actions().sendKeys(Key.F8).perform()
    const value = await driver.findElement(By.id("plain")).getAttribute("value")
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(80)
    await driver.actions().sendKeys(">").perform()
    await driver.sleep(200)
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe(value)
})
