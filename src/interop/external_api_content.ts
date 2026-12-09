/** Content half of Tridactyl's keymap-only external extension API.
 *
 * The handler runs in Tridactyl's content script, normally the top frame of
 * the sender's tab. It discovers the keys in the user's external maps and
 * runs one of them by key. A client only ever reaches its own
 * `external<context>@<client-id>maps` namespace, which is empty unless the
 * user has bound something for it. `runbinding` awaits the command so a hint
 * binding resolves only when the user selects or cancels.
 */

import {
    errorText,
    externalBindingKeys,
    failure,
    resolveExternalBinding,
} from "@src/interop/external_api"
import {
    ExternalApiCommand,
    ExternalApiResponse,
} from "@src/interop/external_api_types"

export interface ExternalApiDependencies {
    /** The client's own `external<context>@<client-id>maps`. */
    externalBindingMap(client: string, context: string): Record<string, string>
    runExternalBinding(command: string): Promise<unknown>
}

/** Run one external command already validated by the background handler.
 * Async because a binding may itself be asynchronous, as `hint` is. */
export async function handleExternalCommand(
    command: ExternalApiCommand,
    client: string,
    args: string[],
    deps: ExternalApiDependencies,
): Promise<ExternalApiResponse> {
    try {
        switch (command) {
            case "bindings": {
                const bindings: Record<string, string[]> = {}
                for (const context of args)
                    bindings[context] = externalBindingKeys(
                        deps.externalBindingMap(client, context),
                    )
                return { ok: true, bindings }
            }
            case "runbinding": {
                const [context, key] = args
                const excmd = resolveExternalBinding(
                    deps.externalBindingMap(client, context),
                    key,
                )
                if (excmd === undefined) return { ok: true, handled: false }
                await deps.runExternalBinding(excmd)
                return { ok: true, handled: true }
            }
        }
    } catch (error) {
        return failure(errorText(error))
    }
}

/** Build the `browser.runtime.onMessage` listener used in the content script.
 * Returning a Promise (rather than calling `sendResponse` later) keeps the
 * message channel open for asynchronous bindings. */
export function makeExternalApiListener(deps: ExternalApiDependencies) {
    return (message: unknown): Promise<ExternalApiResponse> | undefined => {
        if (
            !message ||
            typeof message !== "object" ||
            (message as { type?: unknown }).type !== "external_api_command"
        )
            return undefined
        const externalMessage = message as {
            client: string
            command: ExternalApiCommand
            args: string[]
        }
        return handleExternalCommand(
            externalMessage.command,
            externalMessage.client,
            externalMessage.args,
            deps,
        )
    }
}

export function registerExternalApiContent(
    deps: ExternalApiDependencies,
): void {
    browser.runtime.onMessage.addListener(makeExternalApiListener(deps))
}
