/** Background half of the Vimceratops host interface.
 *
 * The external listener validates the sender and the envelope, then forwards
 * the command to the top frame of the sender's own tab. Tridactyl's content
 * controller lives in the top frame and owns the actual mode/hint state.
 */

import {
    errorText,
    failure,
    parseRequest,
    VIMCERATOPS_EXTENSION_ID,
    VimceratopsResponse,
} from "@src/interop/vimceratops"
import Logger from "@src/lib/logging"

const logger = new Logger("vimceratops")

interface ExternalSender {
    id?: string
    tab?: { id?: number }
}

interface HostTabMessage {
    type: "vimceratops_host"
    command: string
    args: string[]
}

function isResponse(value: unknown): value is VimceratopsResponse {
    return (
        !!value &&
        typeof value === "object" &&
        typeof (value as VimceratopsResponse).ok === "boolean"
    )
}

/** Handle one message from another extension. An unauthorized sender is
 * ignored silently: the interface should not reveal whether it is present to
 * an extension that is not allowed to use it. */
export function handleExternalMessage(
    message: unknown,
    sender: ExternalSender | undefined,
): Promise<VimceratopsResponse> | undefined {
    if (!sender || sender.id !== VIMCERATOPS_EXTENSION_ID) return undefined

    const parsed = parseRequest(message)
    if ("error" in parsed) return Promise.resolve(failure(parsed.error))

    const tabId = sender.tab?.id
    if (tabId === undefined) return Promise.resolve(failure("no sender tab"))

    const tabMessage: HostTabMessage = {
        type: "vimceratops_host",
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
            logger.debug("host command failed", parsed.command, error)
            return failure(errorText(error))
        })
}

export function registerVimceratopsInterop(): void {
    browser.runtime.onMessageExternal.addListener(handleExternalMessage)
}
