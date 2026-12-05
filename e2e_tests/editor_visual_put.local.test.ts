import { createServer } from "http"
import { AddressInfo } from "net"
import { By, Key } from "selenium-webdriver"
import { Driver } from "selenium-webdriver/firefox"
import { getDriver, quitDrivers } from "./utils"

jest.setTimeout(35000)

// Visual p replaces the selection with the unnamed register: a
// charwise register replaces the selected characters, a linewise one
// replaces the touched line units, and over selected whole lines a
// charwise register makes the first unit its text and removes the rest.

const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html")
    const markup = request.url === "/only"
        ? '<!doctype html><div contenteditable="true" id="rich"><p>alpha beta</p></div><textarea id="plain"></textarea>'
        : '<!doctype html><div contenteditable="true" id="rich"><p>alpha beta</p><p>gamma delta</p><p>epsilon</p></div><textarea id="plain"></textarea>'
    response.end(markup)
})

beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
})
afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})
afterEach(quitDrivers)

async function openEditor(driver: Driver, path = "/") {
    await driver.executeScript(`
        return (async () => {
            await tri.config.set("imaps", "<F8>", "mode input")
            await tri.config.set("inputmaps", "y", "text.operator_start y")
            await tri.config.set("inputmaps", "Y", "text.yank_to_line_end")
            await tri.config.set("inputmaps", "v", "mode editorvisual")
            await tri.config.set("inputmaps", "V", "text.visual_line_start")
            await tri.config.set("inputmodeblockunmapped", "true")
        })()
    `)
    await driver.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`)
}

async function primeRegister(driver: Driver, linewise: boolean) {
    await driver.findElement(By.id("plain")).click()
    await driver.actions().sendKeys(Key.F8).perform()
    await driver.executeScript(`
        const plain = document.getElementById("plain")
        plain.value = "NEW"
        plain.setSelectionRange(0, 0)
        return true
    `)
    if (linewise) {
        await driver.actions().sendKeys("y").perform()
        await driver.sleep(60)
        await driver.actions().sendKeys("y").perform()
    } else {
        await driver.actions().sendKeys("Y").perform()
    }
    await driver.sleep(120)
}

async function openRich(driver: Driver, paragraph: number, offset: number) {
    await driver.findElement(By.id("rich")).click()
    await driver.actions().sendKeys(Key.F8).perform()
    await driver.executeScript(`
        const text = document.querySelectorAll("#rich p")[${paragraph}].firstChild
        document.getSelection().setBaseAndExtent(text, ${offset}, text, ${offset})
        return true
    `)
}

const richLines = (driver: Driver) => driver.executeScript<string[]>(
    'return [...document.querySelectorAll("#rich > p")].map(p => p.textContent)')

test("a charwise register replaces the selected characters", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await primeRegister(driver, false)
    await openRich(driver, 0, 0)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("l", "l", "l").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(300)
    expect(await richLines(driver)).toEqual(["NEWha beta", "gamma delta", "epsilon"])
    expect(await driver.executeScript<boolean>('return document.execCommand("undo")')).toBe(true)
    expect(await richLines(driver)).toEqual(["alpha beta", "gamma delta", "epsilon"])
})

test("a linewise register replaces the line a charwise selection touches", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await primeRegister(driver, true)
    await openRich(driver, 1, 2)
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("l", "l").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(400)
    expect(await richLines(driver)).toEqual(["alpha beta", "NEW", "epsilon"])
})

test("a linewise register replaces the selected whole lines", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await primeRegister(driver, true)
    await openRich(driver, 1, 2)
    await driver.actions().sendKeys("V").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(400)
    expect(await richLines(driver)).toEqual(["alpha beta", "NEW", "epsilon"])
})

test("a linewise register replaces several selected lines with its lines", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await primeRegister(driver, true)
    await openRich(driver, 1, 2)
    await driver.actions().sendKeys("V").perform()
    await driver.actions().sendKeys("j").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(400)
    expect(await richLines(driver)).toEqual(["alpha beta", "NEW"])
})

test("a charwise register over selected lines makes the first their text", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await primeRegister(driver, false)
    await openRich(driver, 1, 2)
    await driver.actions().sendKeys("V").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(400)
    expect(await richLines(driver)).toEqual(["alpha beta", "NEW", "epsilon"])
})

test("a charwise register over several selected lines removes the rest", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await primeRegister(driver, false)
    await openRich(driver, 1, 2)
    await driver.actions().sendKeys("V").perform()
    await driver.actions().sendKeys("j").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(400)
    expect(await richLines(driver)).toEqual(["alpha beta", "NEW"])
})

test("a linewise register replaces the only line instead of dropping it", async () => {
    const driver = await getDriver()
    await openEditor(driver, "/only")
    await primeRegister(driver, true)
    await openRich(driver, 0, 2)
    await driver.actions().sendKeys("V").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(400)
    expect(await richLines(driver)).toEqual(["NEW"])
})

test("a linewise register replaces every selected line, first to last", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await primeRegister(driver, true)
    await openRich(driver, 0, 2)
    await driver.actions().sendKeys("V").perform()
    await driver.actions().sendKeys("j").perform()
    await driver.actions().sendKeys("j").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(400)
    expect(await richLines(driver)).toEqual(["NEW"])
})

test("a linewise register replaces selected textarea lines", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await primeRegister(driver, true)
    await driver.findElement(By.id("plain")).click()
    await driver.actions().sendKeys(Key.F8).perform()
    await driver.executeScript(`
        const plain = document.getElementById("plain")
        plain.value = "one\\ntwo\\nthree"
        plain.setSelectionRange(5, 5)
        return true
    `)
    await driver.actions().sendKeys("V").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(200)
    expect(await driver.findElement(By.id("plain")).getAttribute("value")).toBe("one\nNEW\nthree")
})

test("an empty register declines and keeps the text", async () => {
    const driver = await getDriver()
    await openEditor(driver)
    await openRich(driver, 0, 0)
    const before = await driver.executeScript<string>('return document.getElementById("rich").innerHTML')
    await driver.actions().sendKeys("v").perform()
    await driver.actions().sendKeys("l", "l").perform()
    await driver.actions().sendKeys("p").perform()
    await driver.sleep(200)
    expect(await driver.executeScript<string>('return document.getElementById("rich").innerHTML')).toBe(before)
    expect(await richLines(driver)).toEqual(["alpha beta", "gamma delta", "epsilon"])
})
