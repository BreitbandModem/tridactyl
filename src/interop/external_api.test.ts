/** Tests for Tridactyl's generic external extension API. */

import {
    failure,
    parseExternalRequest,
    REGISTERED_CLIENTS,
    serializeHintTarget,
} from "@src/interop/external_api"
import {
    EXTERNAL_API_NAME,
    EXTERNAL_API_VERSION,
} from "@src/interop/external_api_types"
import { handleExternalMessage } from "@src/interop/external_api_background"
import {
    ExternalApiDependencies,
    handleExternalCommand,
} from "@src/interop/external_api_content"
import { contentState } from "@src/content/state_content"

const clientId = REGISTERED_CLIENTS[0]
const sender = { id: clientId, tab: { id: 7 } }

function request(command: string, args: string[] = []) {
    return {
        api: EXTERNAL_API_NAME,
        version: EXTERNAL_API_VERSION,
        command,
        args,
    }
}

function deps(
    overrides: Partial<ExternalApiDependencies> = {},
): ExternalApiDependencies {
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
            expect(parseExternalRequest(request(command))).toEqual({
                command,
                args: [],
            })
        }
        expect(parseExternalRequest(request("mode", ["normal"]))).toEqual({
            command: "mode",
            args: ["normal"],
        })
    })

    test.each([
        [{ ...request("ping"), api: "other" }, "unknown api"],
        [{ ...request("ping"), version: 2 }, "unsupported version"],
        [request("js"), "unknown command"],
        [request("composite", ["x"]), "unknown command"],
        [request("mode"), "mode needs one non-empty argument"],
        [{ ...request("mode"), args: [1] }, "args must be strings"],
        [request("hint", ["-F"]), "hint takes no arguments"],
        [request("ping", ["x"]), "ping takes no arguments"],
    ])("rejects %j", (message, error) => {
        expect(parseExternalRequest(message)).toEqual({ error })
    })

    test("does not serialize a non-element value", () => {
        expect(serializeHintTarget("")).toBeUndefined()
        expect(serializeHintTarget(undefined)).toBeUndefined()
    })

    test("serializes only safe target fields", () => {
        const link = document.createElement("a")
        link.id = "target"
        link.href = "https://example.com/"
        expect(serializeHintTarget(link)).toEqual({
            tag: "A",
            id: "target",
            href: "https://example.com/",
        })
    })
})

describe("background handler", () => {
    test("ignores an unauthorized sender", () => {
        expect(
            handleExternalMessage(request("ping"), {
                id: "other@example.com",
                tab: { id: 7 },
            }),
        ).toBeUndefined()
        expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
    })

    test("rejects a malformed request from an authorized sender", async () => {
        await expect(
            handleExternalMessage(request("js"), sender),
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
            handleExternalMessage(request("mode", ["normal"]), sender),
        ).resolves.toEqual(response)
        expect(browser.tabs.sendMessage).toHaveBeenCalledWith(
            7,
            {
                type: "external_api_command",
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
            handleExternalMessage(request("ping"), sender),
        ).resolves.toEqual(failure("Receiving end does not exist"))
    })

    test("requires the sender's tab", async () => {
        await expect(
            handleExternalMessage(request("ping"), { id: clientId }),
        ).resolves.toEqual(failure("no sender tab"))
    })
})

describe("content handler", () => {
    test("ping reports capabilities and the current mode", async () => {
        contentState.mode = "insert"
        const dependencies = deps()
        await expect(
            handleExternalCommand("ping", [], dependencies),
        ).resolves.toEqual({
            ok: true,
            api: EXTERNAL_API_NAME,
            version: EXTERNAL_API_VERSION,
            commands: ["ping", "mode", "unfocus", "hint"],
            mode: "insert",
        })
        expect(dependencies.mode).not.toHaveBeenCalled()
        expect(dependencies.hint).not.toHaveBeenCalled()
    })

    test("mode runs vanilla mode and reports the post-state", async () => {
        const dependencies = deps()
        await expect(
            handleExternalCommand("mode", ["normal"], dependencies),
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
            handleExternalCommand("unfocus", [], dependencies),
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
            handleExternalCommand("hint", [], dependencies),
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
            handleExternalCommand("hint", [], dependencies),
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
            handleExternalCommand("hint", [], dependencies),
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
            handleExternalCommand("hint", [], dependencies),
        ).resolves.toEqual(failure("no hint targets"))
    })

    test("rejects unknown commands and hint arguments", async () => {
        await expect(
            handleExternalCommand("native", [], deps()),
        ).resolves.toEqual(failure("unknown command"))
        await expect(
            handleExternalCommand("hint", ["-F"], deps()),
        ).resolves.toEqual(failure("hint takes no arguments"))
    })
})
