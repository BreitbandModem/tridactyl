jest.mock("@src/lib/config", () => ({
    addChangeListener: jest.fn(),
    get: jest.fn(),
}))

import * as config from "@src/lib/config"
import { hide, showKeys } from "@src/content/keypressoverlay"

const mockedGet = config.get as unknown as jest.Mock

function banner() {
    return document.querySelector(".TridactylKeyOverlay")
}

beforeEach(() => {
    jest.useFakeTimers()
    mockedGet.mockReturnValue("true")
    hide()
})

afterEach(() => {
    hide()
    jest.useRealTimers()
})

test("does not show keys when the setting is disabled", () => {
    mockedGet.mockReturnValue("false")

    showKeys("j")

    expect(banner()).toBeNull()
})

test("shows mapped keys and fades them out", () => {
    showKeys("g")
    expect(banner()?.textContent).toBe("g")

    showKeys("gg")
    expect(banner()?.textContent).toBe("gg")

    jest.advanceTimersByTime(2000)
    expect(banner()?.classList.contains("TridactylKeyOverlayHidden")).toBe(true)

    jest.advanceTimersByTime(300)
    expect(banner()).toBeNull()
})

test("resets the decay timer when another mapped key is shown", () => {
    showKeys("g")
    jest.advanceTimersByTime(1500)

    showKeys("gg")
    jest.advanceTimersByTime(1500)
    expect(banner()?.classList.contains("TridactylKeyOverlayHidden")).toBe(
        false,
    )

    jest.advanceTimersByTime(500)
    expect(banner()?.classList.contains("TridactylKeyOverlayHidden")).toBe(true)
})
