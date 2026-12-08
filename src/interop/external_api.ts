/** Shared validation for Tridactyl's generic external extension API.
 *
 * The protocol is intentionally narrow. Clients may only invoke the four
 * commands below; arbitrary excmds, `js`, `native` and raw composites never
 * cross the boundary.
 */

import {
    EXTERNAL_API_COMMANDS,
    EXTERNAL_API_NAME,
    EXTERNAL_API_VERSION,
    ExternalApiCommand,
    ExternalApiResponse,
    ExternalHintTarget,
    MAX_EXTERNAL_API_ARGS,
    MAX_EXTERNAL_API_ARG_LENGTH,
} from "@src/interop/external_api_types"

/** Manifest IDs of extensions allowed to call the external API. Add a client
 * here after agreeing on its ID. An unauthorized sender is ignored. */
export const REGISTERED_CLIENTS: readonly string[] = [
    "{12592dde-4ffd-491c-bd88-4d144050e12f}",
]

export function isRegisteredClient(id: unknown): id is string {
    return typeof id === "string" && REGISTERED_CLIENTS.includes(id)
}

export function failure(error: string): ExternalApiResponse {
    return { ok: false, error }
}

export function errorText(error: unknown): string {
    if (error instanceof Error && error.message) return error.message
    if (typeof error === "string" && error) return error
    return "unknown error"
}

export function isExternalApiCommand(
    value: unknown,
): value is ExternalApiCommand {
    return (
        typeof value === "string" &&
        (EXTERNAL_API_COMMANDS as readonly string[]).includes(value)
    )
}

interface ParsedCommand {
    command: ExternalApiCommand
    args: string[]
}

/** Validate a command and its arguments. The returned error is safe to send
 * back to an authorized caller. */
export function parseExternalCommand(
    command: unknown,
    rawArgs: unknown,
): ParsedCommand | { error: string } {
    if (!isExternalApiCommand(command)) return { error: "unknown command" }
    if (rawArgs === undefined) rawArgs = []
    if (!Array.isArray(rawArgs)) return { error: "args must be an array" }
    if (rawArgs.length > MAX_EXTERNAL_API_ARGS)
        return { error: "too many args" }
    const args: string[] = []
    for (const arg of rawArgs) {
        if (typeof arg !== "string") return { error: "args must be strings" }
        if (arg.length > MAX_EXTERNAL_API_ARG_LENGTH)
            return { error: "argument too long" }
        args.push(arg)
    }
    if (command === "mode") {
        if (args.length !== 1 || !args[0])
            return { error: "mode needs one non-empty argument" }
    } else if (args.length !== 0) {
        return { error: `${command} takes no arguments` }
    }
    return { command, args }
}

/** Validate an external envelope and return the command, or an error string. */
export function parseExternalRequest(
    message: unknown,
): ParsedCommand | { error: string } {
    if (!message || typeof message !== "object")
        return { error: "message must be an object" }
    const request = message as Partial<{
        api: unknown
        version: unknown
        command: unknown
        args: unknown
    }>
    if (request.api !== EXTERNAL_API_NAME) return { error: "unknown api" }
    if (request.version !== EXTERNAL_API_VERSION)
        return { error: "unsupported version" }
    return parseExternalCommand(request.command, request.args)
}

/** A serializable hint target. Only fields that are safe to expose cross an
 * extension boundary; the element itself never leaves Tridactyl. */
export function serializeHintTarget(
    value: unknown,
): ExternalHintTarget | undefined {
    if (!value || typeof value !== "object") return undefined
    const element = value as Element
    // Elements from a same-origin iframe have that frame's Element
    // constructor, so `instanceof Element` is not reliable here.
    if ((element as { nodeType?: unknown }).nodeType !== 1) return undefined
    if (typeof element.tagName !== "string") return undefined
    const target: ExternalHintTarget = {
        tag: element.tagName,
        id: typeof element.id === "string" ? element.id : "",
    }
    const href = (element as Element & { href?: unknown }).href
    if (typeof href === "string" && href) target.href = href
    return target
}
