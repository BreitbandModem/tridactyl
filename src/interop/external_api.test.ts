/** Tests for Tridactyl's generic external extension API. */

import {
    EXTERNAL_INHERITS_KEY,
    externalBindingKeys,
    failure,
    parseExternalRequest,
    REGISTERED_CLIENTS,
    resolveExternalBinding,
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

const emptyBindings: Record<string, string> = {}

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
        externalBindingMap: jest.fn(() => emptyBindings),
        runExternalBinding: jest.fn(async () => undefined),
        ...overrides,
    }
}

beforeEach(() => {
    contentState.mode = "normal"
    document.body.innerHTML = ""
    jest.mocked(browser.tabs.sendMessage).mockReset()
})

describe("protocol", () => {
    test("accepts the commands with valid arguments", () => {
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
        expect(
            parseExternalRequest(request("hint", ["-J", "-c", ".toolbar"])),
        ).toEqual({
            command: "hint",
            args: ["-J", "-c", ".toolbar"],
        })
        expect(
            parseExternalRequest(
                request("bindings", ["normal", "visual", "visualline"]),
            ),
        ).toEqual({
            command: "bindings",
            args: ["normal", "visual", "visualline"],
        })
        expect(
            parseExternalRequest(request("runbinding", ["visual", "<C-a>"])),
        ).toEqual({
            command: "runbinding",
            args: ["visual", "<C-a>"],
        })
    })

    test.each([
        [{ ...request("ping"), api: "other" }, "unknown api"],
        [{ ...request("ping"), version: 2 }, "unsupported version"],
        [request("js"), "unknown command"],
        [request("composite", ["x"]), "unknown command"],
        [request("mode"), "mode needs one non-empty argument"],
        [{ ...request("mode"), args: [1] }, "args must be strings"],
        [request("ping", ["x"]), "ping takes no arguments"],
        [request("bindings"), "bindings needs 1-8 contexts"],
        [request("bindings", []), "bindings needs 1-8 contexts"],
        [
            request("bindings", [
                "normal",
                "a",
                "b",
                "c",
                "d",
                "e",
                "f",
                "g",
                "h",
            ]),
            "too many args",
        ],
        [request("bindings", ["../nmaps"]), "invalid context"],
        [request("bindings", ["normal", ""]), "invalid context"],
        [
            request("runbinding", ["visual"]),
            "runbinding needs a context and a key",
        ],
        [
            request("runbinding", ["visual", ""]),
            "runbinding needs a context and a key",
        ],
        [
            request("runbinding", ["visual", "a", "b"]),
            "runbinding needs a context and a key",
        ],
        [request("runbinding", ["../visual", "f"]), "invalid context"],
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

describe("external bindings", () => {
    test("canonicalises, filters and sorts keys", () => {
        const keys = externalBindingKeys({
            f: "hint -c .toolbar",
            gg: "scrollto 0",
            "<Space>": "hint -c .menu",
            "<D-z>": "undo",
            "<U-z>": "undo",
            [EXTERNAL_INHERITS_KEY]: "nmaps",
        })
        expect(keys).toEqual(["<Space>", "f", "gg"])
    })

    test("resolves a requested key regardless of its spelling", () => {
        const map = {
            gg: "scrollto 0",
            "<Space>": "hint -c .menu",
        }
        expect(resolveExternalBinding(map, "gg")).toBe("scrollto 0")
        expect(resolveExternalBinding(map, "<Space>")).toBe("hint -c .menu")
        expect(resolveExternalBinding(map, "g")).toBeUndefined()
        expect(resolveExternalBinding(map, "<D-z>")).toBeUndefined()
        expect(resolveExternalBinding(undefined, "f")).toBeUndefined()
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
            commands: [
                "ping",
                "mode",
                "unfocus",
                "hint",
                "bindings",
                "runbinding",
            ],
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

    test("hint reports rapid cancellation as cancelled", async () => {
        const dependencies = deps({ hint: jest.fn(async () => []) })
        await expect(
            handleExternalCommand("hint", ["-q"], dependencies),
        ).resolves.toMatchObject({
            ok: true,
            status: "cancelled",
            hintActive: false,
        })
    })

    test("hint reports a non-empty rapid selection as selected", async () => {
        const dependencies = deps({
            hint: jest.fn(async () => [document.createElement("a")]),
        })
        await expect(
            handleExternalCommand("hint", ["-q"], dependencies),
        ).resolves.toMatchObject({
            ok: true,
            status: "selected",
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

    test("rejects a second hint while the first is still starting", async () => {
        let finishHint: (value: string) => void = () => {}
        const hint = jest.fn(
            () => new Promise<string>(resolve => (finishHint = resolve)),
        )
        const first = handleExternalCommand("hint", [], deps({ hint }))
        // The first request is waiting for the hint resolver, but has not
        // set contentState.mode yet.
        await expect(
            handleExternalCommand("hint", [], deps()),
        ).resolves.toEqual(failure("hint already active"))
        finishHint("")
        await expect(first).resolves.toMatchObject({
            ok: true,
            status: "cancelled",
        })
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

    test("passes hint arguments through unchanged", async () => {
        const hint = jest.fn(async () => "")
        const dependencies = deps({ hint })
        const args = ["-Jc", ".toolbar", "-x", ".ignored", "-f", "Edit"]
        await expect(
            handleExternalCommand("hint", args, dependencies),
        ).resolves.toMatchObject({ ok: true, status: "cancelled" })
        expect(hint).toHaveBeenCalledWith(args)
    })

    test("passes other hint flags through as capabilities", async () => {
        const hint = jest.fn(async () => "")
        const dependencies = deps({ hint })
        await handleExternalCommand("hint", ["-b"], dependencies)
        expect(hint).toHaveBeenCalledWith(["-b"])
    })

    test("a plain hint still runs with no arguments", async () => {
        const hint = jest.fn(async () => "")
        const dependencies = deps({ hint })
        await handleExternalCommand("hint", [], dependencies)
        expect(hint).toHaveBeenCalledWith([])
    })

    test.each([
        [["-F", "e => e"], "hint callbacks are not allowed"],
        [["-W", "js", "alert(1)"], "hint excmds are not allowed"],
        [["-cF", ".toolbar", "e => e"], "hint callbacks are not allowed"],
        [["-JcW", ".toolbar", "js", "alert(1)"], "hint excmds are not allowed"],
    ])("rejects hint code-execution flags %j", async (args, error) => {
        const dependencies = deps()
        await expect(
            handleExternalCommand("hint", args, dependencies),
        ).resolves.toEqual(failure(error))
        expect(dependencies.hint).not.toHaveBeenCalled()
    })

    test("rejects unknown commands", async () => {
        await expect(
            handleExternalCommand("native", [], deps()),
        ).resolves.toEqual(failure("unknown command"))
    })

    test("bindings merges shared and context maps without commands", async () => {
        const dependencies = deps({
            externalBindingMap: jest.fn((context: string) =>
                context === "visual"
                    ? { f: "hint -c .toolbar", "<D-z>": "undo" }
                    : { gs: "hint -c .toolbar", f: "find" },
            ),
        })
        await expect(
            handleExternalCommand(
                "bindings",
                ["normal", "visual", "visualline"],
                dependencies,
            ),
        ).resolves.toEqual({
            ok: true,
            bindings: {
                normal: ["f", "gs"],
                visual: ["f"],
                visualline: ["f", "gs"],
            },
        })
        expect(dependencies.externalBindingMap).toHaveBeenCalledWith("normal")
        expect(dependencies.externalBindingMap).toHaveBeenCalledWith("visual")
        expect(dependencies.externalBindingMap).toHaveBeenCalledWith(
            "visualline",
        )
        expect(dependencies.runExternalBinding).not.toHaveBeenCalled()
    })

    test("runbinding executes the configured command and reports state", async () => {
        const runExternalBinding = jest.fn(async () => undefined)
        const dependencies = deps({
            externalBindingMap: jest.fn(() => ({
                f: "hint -c .toolbar",
            })),
            runExternalBinding,
        })
        contentState.mode = "normal"
        await expect(
            handleExternalCommand("runbinding", ["visual", "f"], dependencies),
        ).resolves.toMatchObject({
            ok: true,
            handled: true,
            mode: "normal",
            hintActive: false,
        })
        expect(runExternalBinding).toHaveBeenCalledWith("hint -c .toolbar")
        expect(dependencies.externalBindingMap).toHaveBeenCalledWith("visual")
    })

    test("runbinding reports a stale or unknown key as unhandled", async () => {
        const dependencies = deps({
            externalBindingMap: jest.fn(() => ({ f: "hint" })),
        })
        await expect(
            handleExternalCommand("runbinding", ["visual", "g"], dependencies),
        ).resolves.toMatchObject({ ok: true, handled: false })
        expect(dependencies.runExternalBinding).not.toHaveBeenCalled()
    })

    test("turns a runExternalBinding rejection into an error response", async () => {
        const dependencies = deps({
            externalBindingMap: jest.fn(() => ({ f: "hint" })),
            runExternalBinding: jest.fn(async () => {
                throw new Error("no hint targets")
            }),
        })
        await expect(
            handleExternalCommand("runbinding", ["visual", "f"], dependencies),
        ).resolves.toEqual(failure("no hint targets"))
    })
})
