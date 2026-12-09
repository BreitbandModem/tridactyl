/** Tests for Tridactyl's keymap-only external extension API. */

import {
    EXTERNAL_INHERITS_KEY,
    externalBindingKeys,
    externalMapName,
    failure,
    parseExternalRequest,
    resolveExternalBinding,
} from "@src/interop/external_api"
import {
    EXTERNAL_API_NAME,
    EXTERNAL_API_VERSION,
} from "@src/interop/external_api_types"
import { handleExternalMessage } from "@src/interop/external_api_background"
import {
    ExternalApiDependencies,
    handleExternalCommand,
    makeExternalApiListener,
} from "@src/interop/external_api_content"
import { parse_bind_args } from "@src/lib/binding"

const clientId = "{12345678-1234-1234-1234-123456789abc}"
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
        externalBindingMap: jest.fn(() => ({})),
        runExternalBinding: jest.fn(async () => undefined),
        ...overrides,
    }
}

beforeEach(() => {
    document.body.innerHTML = ""
    jest.mocked(browser.tabs.sendMessage).mockReset()
})

describe("protocol", () => {
    test("accepts the commands with valid arguments", () => {
        expect(
            parseExternalRequest(
                request("bindings", ["contextA", "contextB", "contextC"]),
            ),
        ).toEqual({
            command: "bindings",
            args: ["contextA", "contextB", "contextC"],
        })
        expect(
            parseExternalRequest(request("runbinding", ["contextA", "<C-a>"])),
        ).toEqual({
            command: "runbinding",
            args: ["contextA", "<C-a>"],
        })
    })

    test.each([
        [null, "message must be an object"],
        [42, "message must be an object"],
        [{ ...request("bindings", ["contextA"]), api: "other" }, "unknown api"],
        [
            { ...request("bindings", ["contextA"]), version: 2 },
            "unsupported version",
        ],
        [request("js"), "unknown command"],
        [request("hint", ["-c", ".toolbar"]), "unknown command"],
        [request("mode", ["contextA"]), "unknown command"],
        [request("composite", ["x"]), "unknown command"],
        [
            { ...request("bindings", ["contextA"]), args: [1] },
            "args must be strings",
        ],
        [request("bindings"), "bindings needs 1-8 contexts"],
        [request("bindings", []), "bindings needs 1-8 contexts"],
        [
            request("bindings", [
                "contextA",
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
        [request("bindings", ["contextA", ""]), "invalid context"],
        [
            request("runbinding", ["contextA"]),
            "runbinding needs a context and a key",
        ],
        [
            request("runbinding", ["contextA", ""]),
            "runbinding needs a context and a key",
        ],
        [
            request("runbinding", ["contextA", "a", "b"]),
            "runbinding needs a context and a key",
        ],
        [request("runbinding", ["../contextA", "f"]), "invalid context"],
    ])("rejects %j", (message, error) => {
        expect(parseExternalRequest(message)).toEqual({ error })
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

    test("namespaces are per client and collision-free", () => {
        expect(externalMapName(clientId, "mycontext")).toBe(
            `externalmycontext@${clientId}maps`,
        )
        // Crafted near-duplicate IDs cannot share a namespace: a context
        // cannot contain `@`, so the first `@` splits the name.
        expect(externalMapName("a@b.c", "xfoo")).not.toBe(
            externalMapName("a@b.cx", "foo"),
        )
    })

    test("bind creates the client's namespace on demand", () => {
        const args_obj = parse_bind_args(
            `--mode=externalmycontext@${clientId}`,
            "f",
            "hint -c .toolbar",
        )
        expect(args_obj.configName).toBe(externalMapName(clientId, "mycontext"))
    })
})

describe("background handler", () => {
    test("ignores a sender without an extension ID", () => {
        expect(
            handleExternalMessage(request("bindings", ["contextA"]), {
                tab: { id: 7 },
            }),
        ).toBeUndefined()
        expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
    })

    test("rejects a malformed request", async () => {
        await expect(
            handleExternalMessage(request("js"), sender),
        ).resolves.toEqual(failure("unknown command"))
        expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
    })

    test("forwards the client ID and a binding to the sender's tab", async () => {
        const response = { ok: true, handled: true }
        jest.mocked(browser.tabs.sendMessage).mockResolvedValue(response)
        await expect(
            handleExternalMessage(
                request("runbinding", ["contextA", "f"]),
                sender,
            ),
        ).resolves.toEqual(response)
        expect(browser.tabs.sendMessage).toHaveBeenCalledWith(
            7,
            {
                type: "external_api_command",
                client: clientId,
                command: "runbinding",
                args: ["contextA", "f"],
            },
            { frameId: 0 },
        )
    })

    test("turns a missing content script into an error response", async () => {
        jest.mocked(browser.tabs.sendMessage).mockRejectedValue(
            new Error("Receiving end does not exist"),
        )
        await expect(
            handleExternalMessage(request("bindings", ["contextA"]), sender),
        ).resolves.toEqual(failure("Receiving end does not exist"))
    })

    test("rejects an invalid content response", async () => {
        jest.mocked(browser.tabs.sendMessage).mockResolvedValue(undefined)
        await expect(
            handleExternalMessage(request("bindings", ["contextA"]), sender),
        ).resolves.toEqual(failure("invalid response from content script"))
    })

    test("requires the sender's tab", async () => {
        await expect(
            handleExternalMessage(request("bindings", ["contextA"]), {
                id: clientId,
            }),
        ).resolves.toEqual(failure("no sender tab"))
    })
})

describe("content handler", () => {
    test("bindings returns keys per requested context", async () => {
        const dependencies = deps({
            externalBindingMap: jest.fn((_client: string, context: string) =>
                context === "contextB"
                    ? { f: "hint -c .toolbar", "<D-z>": "undo" }
                    : { gs: "hint -c .toolbar", f: "find" },
            ),
        })
        await expect(
            handleExternalCommand(
                "bindings",
                clientId,
                ["contextA", "contextB", "contextC"],
                dependencies,
            ),
        ).resolves.toEqual({
            ok: true,
            bindings: {
                contextA: ["f", "gs"],
                contextB: ["f"],
                contextC: ["f", "gs"],
            },
        })
        expect(dependencies.externalBindingMap).toHaveBeenCalledWith(
            clientId,
            "contextA",
        )
        expect(dependencies.externalBindingMap).toHaveBeenCalledWith(
            clientId,
            "contextB",
        )
        expect(dependencies.externalBindingMap).toHaveBeenCalledWith(
            clientId,
            "contextC",
        )
        expect(dependencies.runExternalBinding).not.toHaveBeenCalled()
    })

    test("runbinding executes the configured command", async () => {
        const runExternalBinding = jest.fn(async () => undefined)
        const dependencies = deps({
            externalBindingMap: jest.fn(() => ({
                f: "hint -c .toolbar",
            })),
            runExternalBinding,
        })
        await expect(
            handleExternalCommand(
                "runbinding",
                clientId,
                ["contextA", "f"],
                dependencies,
            ),
        ).resolves.toEqual({ ok: true, handled: true })
        expect(runExternalBinding).toHaveBeenCalledWith("hint -c .toolbar")
        expect(dependencies.externalBindingMap).toHaveBeenCalledWith(
            clientId,
            "contextA",
        )
    })

    test("runbinding awaits an asynchronous binding", async () => {
        let finish: (value: unknown) => void = () => {}
        const runExternalBinding = jest.fn(
            () => new Promise<unknown>(resolve => (finish = resolve)),
        )
        const dependencies = deps({
            externalBindingMap: jest.fn(() => ({ f: "hint" })),
            runExternalBinding,
        })
        let settled = false
        const response = handleExternalCommand(
            "runbinding",
            clientId,
            ["contextA", "f"],
            dependencies,
        ).then(value => {
            settled = true
            return value
        })

        await Promise.resolve()
        expect(settled).toBe(false)

        finish(undefined)
        await expect(response).resolves.toEqual({ ok: true, handled: true })
    })

    test("runbinding reports a stale or unknown key as unhandled", async () => {
        const dependencies = deps({
            externalBindingMap: jest.fn(() => ({ f: "hint" })),
        })
        await expect(
            handleExternalCommand(
                "runbinding",
                clientId,
                ["contextA", "g"],
                dependencies,
            ),
        ).resolves.toEqual({ ok: true, handled: false })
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
            handleExternalCommand(
                "runbinding",
                clientId,
                ["contextA", "f"],
                dependencies,
            ),
        ).resolves.toEqual(failure("no hint targets"))
    })
})

describe("content listener", () => {
    test("ignores messages that are not for the external API", () => {
        const listener = makeExternalApiListener(deps())
        expect(listener({ type: "alive" })).toBeUndefined()
        expect(listener(undefined)).toBeUndefined()
    })

    test("answers an external command", async () => {
        const listener = makeExternalApiListener(deps())
        await expect(
            listener({
                type: "external_api_command",
                client: clientId,
                command: "bindings",
                args: ["contextA"],
            }),
        ).resolves.toMatchObject({ ok: true })
    })
})
