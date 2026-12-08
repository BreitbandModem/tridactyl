/** Background half of Tridactyl's generic external extension API.
 *
 * The external listener validates the sender and the envelope, then forwards
 * the command to the top frame of the sender's own tab. Tridactyl's content
 * controller lives in the top frame and owns the actual mode/hint state.
 */

import {
    errorText,
    failure,
    isRegisteredClient,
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

/** Handle one message from another extension. An unauthorized sender is
 * ignored silently: the interface should not reveal whether it is present to
 * an extension that is not allowed to use it. */
export function handleExternalMessage(
    message: unknown,
    sender: ExternalSender | undefined,
): Promise<ExternalApiResponse> | undefined {
    if (!sender || !isRegisteredClient(sender.id)) return undefined

    const parsed = parseExternalRequest(message)
    if ("error" in parsed) return Promise.resolve(failure(parsed.error))

    const tabId = sender.tab?.id
    if (tabId === undefined) return Promise.resolve(failure("no sender tab"))

    const tabMessage: ExternalApiTabMessage = {
        type: "external_api_command",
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
