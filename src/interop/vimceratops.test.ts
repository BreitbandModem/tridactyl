/** Tests for the narrow Vimceratops host interface. */

import {
    failure,
    parseRequest,
    serializeTarget,
    VIMCERATOPS_EXTENSION_ID,
} from "@src/interop/vimceratops"
import { handleExternalMessage } from "@src/interop/vimceratops_background"
import {
    handleHostCommand,
    HostDependencies,
} from "@src/interop/vimceratops_content"
import { contentState } from "@src/content/state_content"

const sender = { id: VIMCERATOPS_EXTENSION_ID, tab: { id: 7 } }

function deps(overrides: Partial<HostDependencies> = {}): HostDependencies {
    return {
        mode: jest.fn((mode: string) => {
            contentState.mode = mode as any
        }),
        unfocus: jest.fn(() => {
            contentState.mode = "normal"
        }),
        hint: jest.fn(async () => ""),
        ...overrides,
    }
}

beforeEach(() => {
    contentState.mode = "normal"
    document.body.innerHTML = ""
    jest.mocked(browser.tabs.sendMessage).mockReset()
})

describe("protocol", () => {
    test("accepts the four commands with valid arguments", () => {
        for (const command of ["ping", "unfocus", "hint"]) {
            expect(
                parseRequest({
                    api: "vimceratops",
                    version: 1,
                    command,
                    args: [],
                }),
            ).toEqual({ command, args: [] })
        }
        expect(
            parseRequest({
                api: "vimceratops",
                version: 1,
                command: "mode",
                args: ["normal"],
            }),
        ).toEqual({ command: "mode", args: ["normal"] })
    })

    test.each([
        [{ api: "other", version: 1, command: "ping" }, "unknown api"],
        [
            { api: "vimceratops", version: 2, command: "ping" },
            "unsupported version",
        ],
        [{ api: "vimceratops", version: 1, command: "js" }, "unknown command"],
        [
            {
                api: "vimceratops",
                version: 1,
                command: "composite",
                args: ["x"],
            },
            "unknown command",
        ],
        [
            { api: "vimceratops", version: 1, command: "mode" },
            "mode needs one non-empty argument",
        ],
        [
            { api: "vimceratops", version: 1, command: "mode", args: [1] },
            "args must be strings",
        ],
        [
            { api: "vimceratops", version: 1, command: "hint", args: ["-F"] },
            "hint takes no arguments",
        ],
        [
            { api: "vimceratops", version: 1, command: "ping", args: ["x"] },
            "ping takes no arguments",
        ],
    ])("rejects %j", (message, error) => {
        expect(parseRequest(message)).toEqual({ error })
    })

    test("does not serialize a non-element value", () => {
        expect(serializeTarget("")).toBeUndefined()
        expect(serializeTarget(undefined)).toBeUndefined()
    })

    test("serializes only safe target fields", () => {
        const link = document.createElement("a")
        link.id = "target"
        link.href = "https://example.com/"
        expect(serializeTarget(link)).toEqual({
            tag: "A",
            id: "target",
            href: "https://example.com/",
        })
    })
})

describe("background handler", () => {
    test("ignores an unauthorized sender", () => {
        expect(
            handleExternalMessage(
                { api: "vimceratops", version: 1, command: "ping" },
                { id: "other@example.com", tab: { id: 7 } },
            ),
        ).toBeUndefined()
        expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
    })

    test("rejects a malformed request from an authorized sender", async () => {
        await expect(
            handleExternalMessage(
                { api: "vimceratops", version: 1, command: "js" },
                sender,
            ),
        ).resolves.toEqual(failure("unknown command"))
        expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
    })

    test("forwards mode to the top frame of the sender's tab", async () => {
        const response = {
            ok: true,
            mode: "normal",
            editable: false,
            hintActive: false,
        }
        jest.mocked(browser.tabs.sendMessage).mockResolvedValue(response)
        await expect(
            handleExternalMessage(
                {
                    api: "vimceratops",
                    version: 1,
                    command: "mode",
                    args: ["normal"],
                },
                sender,
            ),
        ).resolves.toEqual(response)
        expect(browser.tabs.sendMessage).toHaveBeenCalledWith(
            7,
            {
                type: "vimceratops_host",
                command: "mode",
                args: ["normal"],
            },
            { frameId: 0 },
        )
    })

    test("turns a missing content script into an error response", async () => {
        jest.mocked(browser.tabs.sendMessage).mockRejectedValue(
            new Error("Receiving end does not exist"),
        )
        await expect(
            handleExternalMessage(
                { api: "vimceratops", version: 1, command: "ping" },
                sender,
            ),
        ).resolves.toEqual(failure("Receiving end does not exist"))
    })

    test("requires the sender's tab", async () => {
        await expect(
            handleExternalMessage(
                { api: "vimceratops", version: 1, command: "ping" },
                { id: VIMCERATOPS_EXTENSION_ID },
            ),
        ).resolves.toEqual(failure("no sender tab"))
    })
})

describe("content handler", () => {
    test("ping reports capabilities without touching the page", async () => {
        const dependencies = deps()
        await expect(
            handleHostCommand("ping", [], dependencies),
        ).resolves.toEqual({
            ok: true,
            api: "vimceratops",
            version: 1,
            commands: ["ping", "mode", "unfocus", "hint"],
        })
        expect(dependencies.mode).not.toHaveBeenCalled()
        expect(dependencies.hint).not.toHaveBeenCalled()
    })

    test("mode runs vanilla mode and reports the post-state", async () => {
        const dependencies = deps()
        await expect(
            handleHostCommand("mode", ["normal"], dependencies),
        ).resolves.toMatchObject({
            ok: true,
            mode: "normal",
            editable: false,
            hintActive: false,
        })
        expect(dependencies.mode).toHaveBeenCalledWith("normal")
    })

    test("unfocus runs vanilla unfocus and reports the post-state", async () => {
        contentState.mode = "insert"
        const dependencies = deps()
        await expect(
            handleHostCommand("unfocus", [], dependencies),
        ).resolves.toMatchObject({
            ok: true,
            mode: "normal",
            hintActive: false,
        })
        expect(dependencies.unfocus).toHaveBeenCalled()
    })

    test("hint reports a selected target without leaking the element", async () => {
        const link = document.createElement("a")
        link.href = "https://example.com/"
        const dependencies = deps({ hint: jest.fn(async () => link) })
        await expect(
            handleHostCommand("hint", [], dependencies),
        ).resolves.toMatchObject({
            ok: true,
            status: "selected",
            target: {
                tag: "A",
                id: "",
                href: "https://example.com/",
            },
            hintActive: false,
        })
    })

    test("hint reports cancellation", async () => {
        const dependencies = deps({ hint: jest.fn(async () => "") })
        await expect(
            handleHostCommand("hint", [], dependencies),
        ).resolves.toMatchObject({
            ok: true,
            status: "cancelled",
            hintActive: false,
        })
    })

    test("rejects a second hint while one is active", async () => {
        contentState.mode = "hint"
        const dependencies = deps()
        await expect(
            handleHostCommand("hint", [], dependencies),
        ).resolves.toEqual(failure("hint already active"))
        expect(dependencies.hint).not.toHaveBeenCalled()
    })

    test("turns a hint failure into an error response", async () => {
        const dependencies = deps({
            hint: jest.fn(async () => {
                throw new Error("no hint targets")
            }),
        })
        await expect(
            handleHostCommand("hint", [], dependencies),
        ).resolves.toEqual(failure("no hint targets"))
    })

    test("rejects unknown commands and hint arguments", async () => {
        await expect(handleHostCommand("native", [], deps())).resolves.toEqual(
            failure("unknown command"),
        )
        await expect(
            handleHostCommand("hint", ["-F"], deps()),
        ).resolves.toEqual(failure("hint takes no arguments"))
    })
})
