import Logger from "@src/lib/logging"
const logger = new Logger("state")

export type ModeName =
    | "normal"
    | "insert"
    | "hint"
    | "ignore"
    | "gobble"
    | "input"
    | "visual"
    | "editorvisual"
    | "editorvisualline"
    | "editoroperator"
    | "editorchar"
    | "nmode"

/** Modes that edit a focused field with Vim keys. All of them are
 * text-editable states, so display code must not report them as plain
 * insert mode. */
export const editorFieldModes = [
    "input",
    "editorchar",
    "editorvisual",
    "editorvisualline",
    "editoroperator",
] as const

export const isEditorFieldMode = (mode: string): boolean =>
    (editorFieldModes as readonly string[]).includes(mode)

export class PrevInput {
    inputId: string
    tab: number
    jumppos?: number
}

class ContentState {
    mode: ModeName = "normal"
    suffix = ""
    group = ""
    current_cmdline = ""
    cmdline_filter = ""
}

export type ContentStateProperty = keyof ContentState

export type ContentStateChangedCallback = (
    property: ContentStateProperty,
    oldMode: string,
    oldValue: string,
    newValue: string,
) => void

const onChangedListeners: ContentStateChangedCallback[] = []

export function addContentStateChangedListener(
    callback: ContentStateChangedCallback,
) {
    onChangedListeners.push(callback)
}

export const contentState = (new Proxy(
    { mode: "normal" },
    {
        get(target, property: ContentStateProperty) {
            return target[property]
        },

        set(target, property: ContentStateProperty, newValue) {
            logger.debug("Content state changed!", property, newValue)

            const oldValue = target[property]
            const mode = target.mode
            target[property] = newValue

            if (oldValue === newValue) return true
            for (const listener of onChangedListeners) {
                listener(property, mode, oldValue, newValue)
            }
            return true
        },
    },
) as any) as ContentState
