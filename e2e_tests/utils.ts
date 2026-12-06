import { promises as fs } from "fs"
import * as path from "path"
import * as process from "process"
import { Browser, Builder, By, Key, WebDriver } from "selenium-webdriver"
import { Driver, Options, ServiceBuilder } from "selenium-webdriver/firefox"
import * as Until from "selenium-webdriver/lib/until"
const env = process.env
const drivers = new Set<Driver>()
let sessionDriver: Driver | undefined
let sessionExtensionUrl: string | undefined
let sessionHandle: string | undefined

/** Returns the path of the newest extension artifact in directory. */
export async function getNewestFileIn(directory: string): Promise<string> {
    try {
        // Get list of files and their stat structs. Directories are ignored:
        // web-ext-artifacts only contains installable zips and xpis.
        const names = await fs.readdir(directory)
        const stats = await Promise.all(
            names.map(async name => {
                const filePath = path.join(directory, name)
                const stat = await fs.stat(filePath)
                if (!stat.isFile() || !/\.(zip|xpi)$/i.test(filePath))
                    return null
                return { path: filePath, mtime: stat.mtime }
            }),
        )

        // Sort by most recent and return the path of the newest file
        return stats
            .filter((entry): entry is { path: string; mtime: Date } => !!entry)
            .sort((a, b) => b.mtime.getTime() - a.mtime.getTime())[0]?.path
    } catch (error) {
        console.error(`Error reading directory ${directory}:`, error)
        throw new Error("Couldn't find extension path")
    }
}

export async function iframeLoaded(driver: Driver) {
    return driver.wait(Until.elementLocated(By.id("cmdline_iframe")))
}

/** Put a reused browser back on the extension page with default config.
 * Tests call getDriver() at the start of each test, so resetting here gives
 * every test an isolated starting point without paying for a new Firefox. */
async function resetDriverSession(driver: Driver): Promise<void> {
    const extensionUrl = sessionExtensionUrl
    if (!extensionUrl) throw new Error("Session has no extension URL")

    // A failed test may have left us inside the command-line iframe.
    try {
        await driver.switchTo().defaultContent()
    } catch (_) {
        // No frame context to leave.
    }

    // Tests that open tabs must not leak them into the next test.
    const handles = await driver.getAllWindowHandles()
    for (const handle of handles) {
        if (handle === sessionHandle) continue
        try {
            await driver.switchTo().window(handle)
            await driver.close()
        } catch (_) {
            // The tab disappeared between listing and closing it.
        }
    }
    try {
        await driver.switchTo().window(sessionHandle)
    } catch (_) {
        // A test closed the session tab; open a replacement.
        await driver.switchTo().newWindow("tab")
        sessionHandle = await driver.getWindowHandle()
    }

    await driver.get(extensionUrl)
    // The content script re-runs after navigation; wait for its API.
    await driver.wait(
        () => driver.executeScript<boolean>("return Boolean(window.tri)"),
        10000,
        "Timed out waiting for window.tri on the extension page",
    )
    // clear("config") resets user bindings and leaves defaults in place;
    // clear("local") would also remove extension state we still need.
    await driver.executeScript('return tri.config.clear("config")')
}

export async function getDriver() {
    if (sessionDriver) {
        await resetDriverSession(sessionDriver)
        return sessionDriver
    }

    const extensionPath = await getNewestFileIn(
        path.resolve("web-ext-artifacts"),
    )

    const options = new Options()
    if (!env["HEADED"]) {
        options.addArguments("--headless")
    }
    const driver = new Builder()
        .forBrowser(Browser.FIREFOX)
        .setFirefoxOptions(options)
        // Required to evaluate scripts in extension pages; only for test browsers.
        .setFirefoxService(new ServiceBuilder().addArguments("--allow-system-access"))
        .build() as unknown as Driver
    drivers.add(driver)

    // This will be the default tab.
    await driver.installAddon(extensionPath, true)
    // Wait for multiple window handles to be available (extension may open in new tab)
    let handles: string[] = []
    await driver.wait(async () => {
        handles = await driver.getAllWindowHandles()
        return handles.length >= 2
    }, 10000, "Timed out waiting for two tabs after extension installation")

    // The extension opens its own tab, but handle order is not guaranteed.
    // Prefer the moz-extension tab over "the last one".
    let extensionHandle: string = handles[handles.length - 1]
    for (const handle of handles) {
        await driver.switchTo().window(handle)
        try {
            const url = await driver.getCurrentUrl()
            if (url.startsWith("moz-extension://")) {
                extensionHandle = handle
                break
            }
        } catch (_) {
            // A tab can disappear while we inspect it; try the next one.
        }
    }
    // Kill every other tab, including the original one.
    for (const handle of handles) {
        if (handle === extensionHandle) continue
        await driver.switchTo().window(handle)
        await driver.close()
    }
    await driver.switchTo().window(extensionHandle)
    await driver.wait(
        () => driver.executeScript<boolean>("return Boolean(window.tri)"),
        60000,
        "Timed out waiting for window.tri in the extension tab",
    )
    // Keep this browser for the rest of the test file. getDriver() resets it
    // between tests; the suite-wide afterAll quits it.
    sessionDriver = driver
    sessionExtensionUrl = await driver.getCurrentUrl()
    sessionHandle = await driver.getWindowHandle()
    // Now return the window that we want to use.
    return driver
}

/**
 * The Firefox profile directory used by a driver.
 *
 * Read it from the session capabilities rather than an object-keyed map:
 * WebDriver objects are thenable, so `await getDriver()` may hand callers a
 * different wrapper than the object an async function returned.
 */
export async function getProfileDir(driver: Driver): Promise<string> {
    const profileDir = (await driver.getCapabilities()).get("moz:profile")
    if (typeof profileDir !== "string")
        throw new Error("Could not determine the Firefox profile directory")
    return profileDir
}

export async function getDriverAndProfileDirs() {
    const driver = await getDriver()
    const profileDir = await getProfileDir(driver)

    // Tridactyl's automatic profile detection is unreliable under WebDriver
    // sessions, especially on Windows and macOS. Point it at the real profile
    // instead of letting guiset/setpref guess.
    await driver.executeScript(
        `return tri.config.set("profiledir", ${JSON.stringify(profileDir)})`,
    )

    return { driver, newProfiles: [profileDir] }
}

/** Kept for existing suites. The browser is now shared across the tests in
 * a file, so per-test cleanup would defeat the purpose; the suite-wide
 * afterAll calls quitAllDrivers instead. */
export async function quitDrivers() {
    // Intentionally empty.
}

/** Quit every browser started in this test file. Best effort: a failed quit
 * must not turn a passing suite into a failure, but it is logged. */
export async function quitAllDrivers() {
    const current = [...drivers]
    sessionDriver = undefined
    sessionExtensionUrl = undefined
    sessionHandle = undefined
    const results = await Promise.allSettled(
        current.map(driver =>
            driver.quit().finally(() => drivers.delete(driver)),
        ),
    )
    for (const result of results) {
        if (result.status === "rejected")
            console.warn("Failed to quit a test browser:", result.reason)
    }
}

const vimToSelenium = {
    Down: Key.ARROW_DOWN,
    Left: Key.ARROW_LEFT,
    Right: Key.ARROW_RIGHT,
    Up: Key.ARROW_UP,
    BS: Key.BACK_SPACE,
    Del: Key.DELETE,
    End: Key.END,
    CR: Key.ENTER,
    Esc: Key.ESCAPE,
    Home: Key.HOME,
    PageDown: Key.PAGE_DOWN,
    PageUp: Key.PAGE_UP,
    Tab: Key.TAB,
    lt: "<",
}

const modToSelenium = {
    A: Key.ALT,
    C: Key.CONTROL,
    M: Key.META,
    S: Key.SHIFT,
}

export async function sendKeys(driver: WebDriver, keys: string) {
    const delay = 100

    async function sendSingleKey(key: string) {
        await driver.actions().sendKeys(key).perform()
        await driver.sleep(delay)
    }

    async function sendSpecialKey(specialKey: string) {
        const noBrackets = specialKey.slice(1, -1)
        if (noBrackets.includes("-")) {
            const [modifiers, key] = noBrackets.split("-")
            const mods = modifiers.split("").map(mod => modToSelenium[mod])
            let actions = driver.actions()
            for (const mod of mods) {
                actions = actions.keyDown(mod)
            }
            actions = actions.sendKeys(vimToSelenium[key] || key)
            for (const mod of mods) {
                actions = actions.keyUp(mod)
            }
            await actions.perform()
        } else {
            await sendSingleKey(vimToSelenium[noBrackets] || noBrackets)
        }
    }

    keys = keys.replace(":", "<S-;>")
    const regexp = /<[^>-]+-?[^>]*>/g
    const specialKeys = keys.match(regexp) || []
    const regularKeys = keys.split(regexp)

    for (let i = 0; i < Math.max(specialKeys.length, regularKeys.length); i++) {
        if (i < regularKeys.length && regularKeys[i]) {
            for (const key of regularKeys[i].split("")) {
                await sendSingleKey(key)
            }
        }
        if (i < specialKeys.length) {
            await sendSpecialKey(specialKeys[i])
        }
    }
}
