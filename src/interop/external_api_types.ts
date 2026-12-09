/** Wire types for Tridactyl's generic external extension API.
 *
 * These are the only shapes a client extension needs. The API is deliberately
 * small and versioned: `ping`, `mode`, `unfocus`, `hint`, `bindings` and
 * `runbinding`. `hint` accepts a validated subset of the normal `:hint`
 * arguments.
 */

export const EXTERNAL_API_NAME = "tridactyl"
export const EXTERNAL_API_VERSION = 1

export const EXTERNAL_API_COMMANDS = [
    "ping",
    "mode",
    "unfocus",
    "hint",
    "bindings",
    "runbinding",
] as const

export type ExternalApiCommand = (typeof EXTERNAL_API_COMMANDS)[number]

/** Maximum number of arguments and length of a single argument. `bindings`
 * may ask for the three guest contexts in one call. */
export const MAX_EXTERNAL_API_ARGS = 8
export const MAX_EXTERNAL_API_ARG_LENGTH = 256

/** A context is a short name such as `normal` or `visualline`. The host only
 * ever composes `externalmaps` and `external${context}maps` from it. */
export const EXTERNAL_CONTEXT_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/** Maximum number of contexts accepted by one `bindings` call. */
export const MAX_EXTERNAL_CONTEXTS = 8

export interface ExternalApiRequest {
    api: typeof EXTERNAL_API_NAME
    version: typeof EXTERNAL_API_VERSION
    command: ExternalApiCommand
    args?: string[]
}

/** The post-state of the host after a command has run. */
export interface ExternalApiState {
    mode: string
    editable: boolean
    hintActive: boolean
}

/** A serializable hint target. The element itself never crosses the extension
 * boundary. */
export interface ExternalHintTarget {
    tag: string
    id: string
    href?: string
}

export type HintStatus = "selected" | "cancelled" | "unavailable"

export interface ExternalApiResponse extends Partial<ExternalApiState> {
    ok: boolean
    error?: string
    api?: string
    version?: number
    commands?: readonly ExternalApiCommand[]
    status?: HintStatus
    target?: ExternalHintTarget
    /** Canonical keys available in each requested external context. Only key
     * strings cross the channel; commands stay in Tridactyl. */
    bindings?: Record<string, string[]>
    /** Whether `runbinding` found and executed a binding for the key. */
    handled?: boolean
}
