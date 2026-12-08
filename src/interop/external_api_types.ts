/** Wire types for Tridactyl's generic external extension API.
 *
 * These are the only shapes a client extension needs. The API is deliberately
 * small and versioned: `ping`, `mode`, `unfocus` and `hint`.
 */

export const EXTERNAL_API_NAME = "tridactyl"
export const EXTERNAL_API_VERSION = 1

export const EXTERNAL_API_COMMANDS = [
    "ping",
    "mode",
    "unfocus",
    "hint",
] as const

export type ExternalApiCommand = (typeof EXTERNAL_API_COMMANDS)[number]

/** Maximum number of arguments and length of a single argument. Version 1
 * needs at most one short mode name. */
export const MAX_EXTERNAL_API_ARGS = 4
export const MAX_EXTERNAL_API_ARG_LENGTH = 256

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
}
