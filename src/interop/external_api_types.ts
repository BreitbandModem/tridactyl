/** Wire types for Tridactyl's keymap-only external extension API.
 *
 * A registered client can discover the keys the user has bound in the
 * external maps and ask Tridactyl to run one of them. Command strings, hint
 * arguments and hint results never cross the channel.
 */

export const EXTERNAL_API_NAME = "tridactyl"
export const EXTERNAL_API_VERSION = 1

export const EXTERNAL_API_COMMANDS = ["bindings", "runbinding"] as const

export type ExternalApiCommand = (typeof EXTERNAL_API_COMMANDS)[number]

/** Maximum number of arguments and length of a single argument. `bindings`
 * may ask for several guest contexts in one call. */
export const MAX_EXTERNAL_API_ARGS = 8
export const MAX_EXTERNAL_API_ARG_LENGTH = 256

/** A context is a short client-chosen name. It becomes part of the client's
 * `external<context>@<client-id>maps` config key. Because a context cannot
 * contain `@`, the first `@` in the key splits it unambiguously, so no two
 * extension IDs can be crafted to share a namespace. */
export const EXTERNAL_CONTEXT_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

export interface ExternalApiRequest {
    api: typeof EXTERNAL_API_NAME
    version: typeof EXTERNAL_API_VERSION
    command: ExternalApiCommand
    args?: string[]
}

export interface ExternalApiResponse {
    ok: boolean
    error?: string
    /** Canonical keys available in each requested external context. Only key
     * strings cross the channel; commands stay in Tridactyl. */
    bindings?: Record<string, string[]>
    /** Whether `runbinding` found and awaited a binding for the key. */
    handled?: boolean
}
