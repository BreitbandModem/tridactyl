/** Shared validation for Tridactyl's keymap-only external extension API.
 *
 * The protocol is intentionally narrow. Clients may only discover the keys
 * the user has bound for them and run one of those keys. Arbitrary excmds,
 * `js`, `native`, hint arguments and raw composites never cross the boundary.
 */

import {
    EXTERNAL_API_COMMANDS,
    EXTERNAL_API_NAME,
    EXTERNAL_API_VERSION,
    EXTERNAL_CONTEXT_PATTERN,
    ExternalApiCommand,
    ExternalApiResponse,
    MAX_EXTERNAL_API_ARGS,
    MAX_EXTERNAL_API_ARG_LENGTH,
} from "@src/interop/external_api_types"
import { canonicaliseMapstr, parseMapstr } from "@src/lib/keyseq"

/** Name of the binding namespace a client owns. The user binds into it with
 * `bind --mode=external<context>@<client-id>`. Contexts cannot contain `@`,
 * so the first `@` splits the name unambiguously and no two extension IDs
 * can be crafted to share a namespace. */
export function externalMapName(client: string, context: string): string {
    return `external${context}@${client}maps`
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

export function isExternalContext(value: unknown): value is string {
    return typeof value === "string" && EXTERNAL_CONTEXT_PATTERN.test(value)
}

/** Bindings inherit from other maps with this key. External maps never
 * inherit, so it is not a key a client can request or run. */
export const EXTERNAL_INHERITS_KEY = "🕷🕷INHERITS🕷🕷"

function canonicalKey(mapstr: string): string | null {
    try {
        const parsed = parseMapstr(mapstr)
        // Direction-specific binds cannot be represented faithfully by a
        // single guest key event, so they are not exposed.
        if (parsed.hasExplicitDirection) return null
        const canonical = canonicaliseMapstr(mapstr)
        return canonical || null
    } catch (_) {
        // A malformed map key is not worth rejecting the whole map for.
        return null
    }
}

/** Canonical, de-duplicated and sorted keys from one external map. */
export function externalBindingKeys(
    map: Record<string, string> | undefined,
): string[] {
    if (!map) return []
    const keys = new Set<string>()
    for (const mapstr of Object.keys(map)) {
        if (mapstr === EXTERNAL_INHERITS_KEY) continue
        if (!map[mapstr]) continue
        const key = canonicalKey(mapstr)
        if (key) keys.add(key)
    }
    return Array.from(keys).sort()
}

/** Resolve a requested key against a raw external map. The command string is
 * returned to the host only; it never leaves Tridactyl. */
export function resolveExternalBinding(
    map: Record<string, string> | undefined,
    requestedKey: string,
): string | undefined {
    if (!map) return undefined
    const requested = canonicalKey(requestedKey)
    if (!requested) return undefined
    for (const [mapstr, command] of Object.entries(map)) {
        if (mapstr === EXTERNAL_INHERITS_KEY) continue
        if (!command) continue
        if (canonicalKey(mapstr) === requested) return command
    }
    return undefined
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
    if (command === "bindings") {
        if (args.length < 1)
            return {
                error: `bindings needs 1-${MAX_EXTERNAL_API_ARGS} contexts`,
            }
        for (const context of args) {
            if (!isExternalContext(context)) return { error: "invalid context" }
        }
    } else if (command === "runbinding") {
        if (args.length !== 2 || !args[0] || !args[1])
            return { error: "runbinding needs a context and a key" }
        if (!isExternalContext(args[0])) return { error: "invalid context" }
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
