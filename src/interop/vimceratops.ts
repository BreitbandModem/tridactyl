/** Narrow host interface for the Vimceratops editor extension.
 *
 * The interface only exposes four commands. It is deliberately not a remote
 * command palette: `mode` and `unfocus` call Tridactyl's vanilla
 * implementations, and `hint` runs Tridactyl's normal hint mode with a
 * completion signal. Arbitrary excmds, `js`, `native` and raw composites
 * never cross this boundary.
 */

export const VIMCERATOPS_API = "vimceratops"
export const VIMCERATOPS_VERSION = 1
export const VIMCERATOPS_EXTENSION_ID = "{12592dde-4ffd-491c-bd88-4d144050e12f}"

export const VIMCERATOPS_COMMANDS = ["ping", "mode", "unfocus", "hint"] as const

export type VimceratopsCommand = (typeof VIMCERATOPS_COMMANDS)[number]

/** Maximum number of arguments and length of a single argument. Version 1
 * needs at most one short mode name. */
export const MAX_ARGS = 4
export const MAX_ARG_LENGTH = 256

export interface VimceratopsRequest {
    api: typeof VIMCERATOPS_API
    version: typeof VIMCERATOPS_VERSION
    command: VimceratopsCommand
    args?: string[]
}

export interface HostState {
    mode: string
    editable: boolean
    hintActive: boolean
}

export interface HintTarget {
    tag: string
    id: string
    href?: string
}

export interface VimceratopsResponse extends Partial<HostState> {
    ok: boolean
    error?: string
    api?: string
    version?: number
    commands?: readonly VimceratopsCommand[]
    status?: "selected" | "cancelled" | "unavailable"
    target?: HintTarget
}

export function failure(error: string): VimceratopsResponse {
    return { ok: false, error }
}

export function errorText(error: unknown): string {
    if (error instanceof Error && error.message) return error.message
    if (typeof error === "string" && error) return error
    return "unknown error"
}

export function isVimceratopsCommand(
    value: unknown,
): value is VimceratopsCommand {
    return (
        typeof value === "string" &&
        (VIMCERATOPS_COMMANDS as readonly string[]).includes(value)
    )
}

interface ParsedRequest {
    command: VimceratopsCommand
    args: string[]
}

/** Validate a command and its arguments. The returned error is safe to send
 * back to an authorized caller. */
export function parseCommand(
    command: unknown,
    rawArgs: unknown,
): ParsedRequest | { error: string } {
    if (!isVimceratopsCommand(command)) return { error: "unknown command" }
    if (rawArgs === undefined) rawArgs = []
    if (!Array.isArray(rawArgs)) return { error: "args must be an array" }
    if (rawArgs.length > MAX_ARGS) return { error: "too many args" }
    const args: string[] = []
    for (const arg of rawArgs) {
        if (typeof arg !== "string") return { error: "args must be strings" }
        if (arg.length > MAX_ARG_LENGTH) return { error: "argument too long" }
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
export function parseRequest(
    message: unknown,
): ParsedRequest | { error: string } {
    if (!message || typeof message !== "object")
        return { error: "message must be an object" }
    const request = message as Partial<VimceratopsRequest>
    if (request.api !== VIMCERATOPS_API) return { error: "unknown api" }
    if (request.version !== VIMCERATOPS_VERSION)
        return { error: "unsupported version" }
    return parseCommand(request.command, request.args)
}

/** A serializable hint target. Only fields that are safe to expose cross an
 * extension boundary; the element itself never leaves Tridactyl. */
export function serializeTarget(value: unknown): HintTarget | undefined {
    if (!value || typeof value !== "object") return undefined
    const element = value as Element
    // Elements from a same-origin iframe have that frame's Element
    // constructor, so `instanceof Element` is not reliable here.
    if ((element as { nodeType?: unknown }).nodeType !== 1) return undefined
    if (typeof element.tagName !== "string") return undefined
    const target: HintTarget = {
        tag: element.tagName,
        id: typeof element.id === "string" ? element.id : "",
    }
    const href = (element as Element & { href?: unknown }).href
    if (typeof href === "string" && href) target.href = href
    return target
}
