/** Template: how a registered client uses the external API.
 *
 * In a real extension the client calls
 * `browser.runtime.sendMessage("<tridactyl-extension-id>", request)`.
 * This test wires the background and content listeners in memory so the same
 * `sendMessage` path can be exercised without installing a second add-on.
 */

import { REGISTERED_CLIENTS } from "@src/interop/external_api"
import { registerExternalApi } from "@src/interop/external_api_background"
import { registerExternalApiContent } from "@src/interop/external_api_content"
import {
    EXTERNAL_API_NAME,
    EXTERNAL_API_VERSION,
} from "@src/interop/external_api_types"
import { contentState } from "@src/content/state_content"

const TRIDACTYL_ID = "tridactyl.vim.betas@cmcaine.co.uk"
const CLIENT_ID = REGISTERED_CLIENTS[0]

test("a registered client can call the external API with sendMessage", async () => {
    const anyBrowser = browser as any
    let externalListener: any
    let contentListener: any

    anyBrowser.runtime.onMessageExternal.addListener.mockImplementation(
        (listener: any) => {
            externalListener = listener
        },
    )
    anyBrowser.runtime.onMessage.addListener.mockImplementation(
        (listener: any) => {
            contentListener = listener
        },
    )
    anyBrowser.tabs.sendMessage.mockImplementation(
        (_tabId: number, message: unknown) => contentListener(message),
    )
    anyBrowser.runtime.sendMessage.mockImplementation(
        (extensionId: string, message: unknown) => {
            if (extensionId !== TRIDACTYL_ID)
                throw new Error("client used the wrong extension id")
            return externalListener(message, {
                id: CLIENT_ID,
                tab: { id: 1 },
            })
        },
    )

    registerExternalApi()
    const runExternalBinding = jest.fn(async () => "")
    const hintMock = jest.fn(async () => "")
    const externalMaps: Record<string, Record<string, string>> = {
        visual: { f: "hint -c .slack-format-button" },
    }
    registerExternalApiContent({
        mode: mode => {
            contentState.mode = mode as any
        },
        unfocus: () => {
            contentState.mode = "normal"
        },
        hint: hintMock,
        externalBindingMap: context => externalMaps[context] || {},
        runExternalBinding,
    })

    const response = await anyBrowser.runtime.sendMessage(TRIDACTYL_ID, {
        api: EXTERNAL_API_NAME,
        version: EXTERNAL_API_VERSION,
        command: "mode",
        args: ["normal"],
    })

    expect(response).toMatchObject({
        ok: true,
        mode: "normal",
        editable: false,
        hintActive: false,
    })

    const ping = await anyBrowser.runtime.sendMessage(TRIDACTYL_ID, {
        api: EXTERNAL_API_NAME,
        version: EXTERNAL_API_VERSION,
        command: "ping",
    })

    expect(ping).toMatchObject({
        ok: true,
        api: EXTERNAL_API_NAME,
        version: EXTERNAL_API_VERSION,
        mode: "normal",
        commands: ["ping", "mode", "unfocus", "hint", "bindings", "runbinding"],
    })

    const bindings = await anyBrowser.runtime.sendMessage(TRIDACTYL_ID, {
        api: EXTERNAL_API_NAME,
        version: EXTERNAL_API_VERSION,
        command: "bindings",
        args: ["normal", "visual"],
    })

    expect(bindings).toEqual({
        ok: true,
        bindings: { normal: [], visual: ["f"] },
    })

    const hintResponse = await anyBrowser.runtime.sendMessage(TRIDACTYL_ID, {
        api: EXTERNAL_API_NAME,
        version: EXTERNAL_API_VERSION,
        command: "hint",
        args: ["-J", "-c", ".slack-format-button"],
    })

    expect(hintResponse).toMatchObject({ ok: true, status: "cancelled" })
    expect(hintMock).toHaveBeenCalledWith(["-J", "-c", ".slack-format-button"])

    const run = await anyBrowser.runtime.sendMessage(TRIDACTYL_ID, {
        api: EXTERNAL_API_NAME,
        version: EXTERNAL_API_VERSION,
        command: "runbinding",
        args: ["visual", "f"],
    })

    expect(run).toMatchObject({
        ok: true,
        handled: true,
        mode: "normal",
        hintActive: false,
    })
    expect(runExternalBinding).toHaveBeenCalledWith(
        "hint -c .slack-format-button",
    )
})
