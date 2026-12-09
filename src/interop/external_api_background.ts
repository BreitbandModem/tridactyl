/** Background half of Tridactyl's keymap-only external extension API.
 *
 * The external listener validates the envelope and forwards the command,
 * with the sender's browser-supplied extension ID, to the top frame of the
 * sender's own tab. Tridactyl's content controller lives in the top frame
 * and resolves keys against the client's own namespace.
 */

import {
    errorText,
    failure,
    parseExternalRequest,
} from "@src/interop/external_api"
import { ExternalApiResponse } from "@src/interop/external_api_types"
import Logger from "@src/lib/logging"

const logger = new Logger("external-api")

interface ExternalSender {
    id?: string
    tab?: { id?: number }
}

interface ExternalApiTabMessage {
    type: "external_api_command"
    /** The sender's browser-supplied extension ID. */
    client: string
    command: string
    args: string[]
}

function isResponse(value: unknown): value is ExternalApiResponse {
    return (
        !!value &&
        typeof value === "object" &&
        typeof (value as ExternalApiResponse).ok === "boolean"
    )
}

/** Handle one message from another extension. The browser supplies the
 * sender's manifest ID, which an extension cannot forge; the client can only
 * ever reach its own `external<context>@<client-id>maps` namespace, which is
 * empty unless the user has bound something for it, so every sender may be
 * answered. A message without an extension ID is ignored. */
export function handleExternalMessage(
    message: unknown,
    sender: ExternalSender | undefined,
): Promise<ExternalApiResponse> | undefined {
    if (!sender || !sender.id) return undefined

    const parsed = parseExternalRequest(message)
    if ("error" in parsed) return Promise.resolve(failure(parsed.error))

    const tabId = sender.tab?.id
    if (tabId === undefined) return Promise.resolve(failure("no sender tab"))

    const tabMessage: ExternalApiTabMessage = {
        type: "external_api_command",
        client: sender.id,
        command: parsed.command,
        args: parsed.args,
    }

    return browser.tabs
        .sendMessage(tabId, tabMessage, { frameId: 0 })
        .then(response => {
            if (isResponse(response)) return response
            return failure("invalid response from content script")
        })
        .catch(error => {
            logger.debug("external command failed", parsed.command, error)
            return failure(errorText(error))
        })
}

export function registerExternalApi(): void {
    browser.runtime.onMessageExternal.addListener(handleExternalMessage)
}
