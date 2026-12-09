/** Content half of Tridactyl's generic external extension API.
 *
 * The handler runs in Tridactyl's content script, normally the top frame of
 * the sender's tab. It invokes the vanilla `mode`, `unfocus` and `hint`
 * implementations and reports the post-state so the client can verify the
 * sequence it composed.
 */

import {
    errorText,
    externalBindingKeys,
    failure,
    parseExternalCommand,
    resolveExternalBinding,
    serializeHintTarget,
} from "@src/interop/external_api"
import {
    EXTERNAL_API_COMMANDS,
    EXTERNAL_API_NAME,
    EXTERNAL_API_VERSION,
    ExternalApiResponse,
    ExternalApiState,
} from "@src/interop/external_api_types"
import { contentState } from "@src/content/state_content"
import { activeElement, isTextEditable } from "@src/lib/dom"
import { HintConfig } from "@src/lib/hint_util"

export interface ExternalApiDependencies {
    mode(mode: string): void
    unfocus(): void
    hint(args: string[]): Promise<unknown>
    /** Merged `externalmaps` and `external${context}maps`. */
    externalBindingMap(context: string): Record<string, string>
    runExternalBinding(command: string): Promise<unknown>
}

/** Parse external `hint` arguments and reject the two code-execution paths:
 * JavaScript callbacks (`-F`) and arbitrary excmds (`-W`). Everything else is
 * a capability the client may use. */
export function parseExternalHintArgs(
    rawArgs: string[],
): { args: string[] } | { error: string } {
    const config = HintConfig.parse(rawArgs)
    if (config.callback !== null)
        return { error: "hint callbacks are not allowed" }
    if (config.excmd !== null) return { error: "hint excmds are not allowed" }
    return { args: rawArgs }
}

export function externalApiPostState(): ExternalApiState {
    const active = activeElement()
    return {
        mode: String(contentState.mode || ""),
        editable: active ? isTextEditable(active) : false,
        hintActive: contentState.mode === "hint",
    }
}

/** Set while an external `hint` request is starting or active. `hint()` only
 * sets `contentState.mode` once it has scanned the page, so the mode check
 * alone would let two concurrent requests start two hint sessions. */
let hintRequestPending = false

/** Run one validated external command. Async because `hint` resolves only
 * after the user selects or cancels a hint. */
export async function handleExternalCommand(
    command: unknown,
    rawArgs: unknown,
    deps: ExternalApiDependencies,
): Promise<ExternalApiResponse> {
    const parsed = parseExternalCommand(command, rawArgs)
    if ("error" in parsed) return failure(parsed.error)

    try {
        switch (parsed.command) {
            case "ping":
                return {
                    ok: true,
                    api: EXTERNAL_API_NAME,
                    version: EXTERNAL_API_VERSION,
                    commands: EXTERNAL_API_COMMANDS,
                    // The current content mode is useful for clients that
                    // want to know whether Tridactyl is already in insert,
                    // normal, hint, ignore, etc.
                    mode: String(contentState.mode || ""),
                }
            case "mode":
                deps.mode(parsed.args[0])
                return { ok: true, ...externalApiPostState() }
            case "unfocus":
                deps.unfocus()
                return { ok: true, ...externalApiPostState() }
            case "hint": {
                if (hintRequestPending || contentState.mode === "hint")
                    return failure("hint already active")
                const hint = parseExternalHintArgs(parsed.args)
                if ("error" in hint) return failure(hint.error)
                hintRequestPending = true
                try {
                    const result = await deps.hint(hint.args)
                    // `reset()` resolves a cancelled non-rapid hint, or a
                    // hint run with no targets, with the empty string. Rapid
                    // hints resolve with an array of selections, which is
                    // empty when the user cancels without selecting one. Any
                    // other value is the selected action's return value.
                    if (
                        result === "" ||
                        (Array.isArray(result) && result.length === 0)
                    ) {
                        return {
                            ok: true,
                            status: "cancelled",
                            ...externalApiPostState(),
                        }
                    }
                    const target = serializeHintTarget(result)
                    return {
                        ok: true,
                        status: "selected",
                        ...(target ? { target } : {}),
                        ...externalApiPostState(),
                    }
                } finally {
                    hintRequestPending = false
                }
            }
            case "bindings": {
                const bindings: Record<string, string[]> = {}
                for (const context of parsed.args)
                    bindings[context] = externalBindingKeys(
                        deps.externalBindingMap(context),
                    )
                return { ok: true, bindings }
            }
            case "runbinding": {
                const [context, key] = parsed.args
                const command = resolveExternalBinding(
                    deps.externalBindingMap(context),
                    key,
                )
                if (command === undefined)
                    return {
                        ok: true,
                        handled: false,
                        ...externalApiPostState(),
                    }
                await deps.runExternalBinding(command)
                return {
                    ok: true,
                    handled: true,
                    ...externalApiPostState(),
                }
            }
        }
    } catch (error) {
        return failure(errorText(error))
    }
}

/** Build the `browser.runtime.onMessage` listener used in the content script.
 * Returning a Promise (rather than calling `sendResponse` later) keeps the
 * message channel open for the asynchronous hint command. */
export function makeExternalApiListener(deps: ExternalApiDependencies) {
    return (message: unknown): Promise<ExternalApiResponse> | undefined => {
        if (
            !message ||
            typeof message !== "object" ||
            (message as { type?: unknown }).type !== "external_api_command"
        )
            return undefined
        const externalMessage = message as {
            command?: unknown
            args?: unknown
        }
        return handleExternalCommand(
            externalMessage.command,
            externalMessage.args,
            deps,
        ).catch(error => failure(errorText(error)))
    }
}

export function registerExternalApiContent(
    deps: ExternalApiDependencies,
): void {
    browser.runtime.onMessage.addListener(makeExternalApiListener(deps))
}
