/** Content half of the Vimceratops host interface.
 *
 * The handler runs in Tridactyl's content script, normally the top frame of
 * the sender's tab. It invokes the vanilla `mode`, `unfocus` and `hint`
 * implementations and reports the post-state so the client can verify the
 * sequence it composed.
 */

import {
    errorText,
    failure,
    HostState,
    parseCommand,
    serializeTarget,
    VIMCERATOPS_API,
    VIMCERATOPS_COMMANDS,
    VIMCERATOPS_VERSION,
    VimceratopsResponse,
} from "@src/interop/vimceratops"
import { contentState } from "@src/content/state_content"
import { activeElement, isTextEditable } from "@src/lib/dom"

export interface HostDependencies {
    mode(mode: string): void
    unfocus(): void
    hint(): Promise<unknown>
}

export function hostPostState(): HostState {
    const active = activeElement()
    return {
        mode: String(contentState.mode || ""),
        editable: active ? isTextEditable(active) : false,
        hintActive: contentState.mode === "hint",
    }
}

/** Run one validated host command. Async because `hint` resolves only after
 * the user selects or cancels a hint. */
export async function handleHostCommand(
    command: unknown,
    rawArgs: unknown,
    deps: HostDependencies,
): Promise<VimceratopsResponse> {
    const parsed = parseCommand(command, rawArgs)
    if ("error" in parsed) return failure(parsed.error)

    try {
        switch (parsed.command) {
            case "ping":
                return {
                    ok: true,
                    api: VIMCERATOPS_API,
                    version: VIMCERATOPS_VERSION,
                    commands: VIMCERATOPS_COMMANDS,
                }
            case "mode":
                deps.mode(parsed.args[0])
                return { ok: true, ...hostPostState() }
            case "unfocus":
                deps.unfocus()
                return { ok: true, ...hostPostState() }
            case "hint": {
                if (contentState.mode === "hint")
                    return failure("hint already active")
                const result = await deps.hint()
                // `reset()` resolves a cancelled hint, or a hint run with no
                // targets, with the empty string. Any other value is the
                // selected action's return value.
                if (result === "") {
                    return {
                        ok: true,
                        status: "cancelled",
                        ...hostPostState(),
                    }
                }
                const target = serializeTarget(result)
                return {
                    ok: true,
                    status: "selected",
                    ...(target ? { target } : {}),
                    ...hostPostState(),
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
export function makeHostListener(deps: HostDependencies) {
    return (message: unknown): Promise<VimceratopsResponse> | undefined => {
        if (
            !message ||
            typeof message !== "object" ||
            (message as { type?: unknown }).type !== "vimceratops_host"
        )
            return undefined
        const hostMessage = message as { command?: unknown; args?: unknown }
        return handleHostCommand(
            hostMessage.command,
            hostMessage.args,
            deps,
        ).catch(error => failure(errorText(error)))
    }
}

export function registerVimceratopsContent(deps: HostDependencies): void {
    browser.runtime.onMessage.addListener(makeHostListener(deps))
}
