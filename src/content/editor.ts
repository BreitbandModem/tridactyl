import {
    messageOwnTab,
    message,
    addListener,
    attributeCaller,
} from "@src/lib/messaging"
import * as DOM from "@src/lib/dom"
import * as _EditorCmds from "@src/lib/editor"
import { contentState, ModeName } from "@src/content/state_content"

let unnamedRegister: { text: string; linewise: boolean } | null = null

function yank(text: string, linewise: boolean) {
    unnamedRegister = { text, linewise }
    contentState.mode = "input"
    return message("excmd_background", "yank", text)
}

// Commands that switch the editor mode when they succeed. Selecting and
// entering the mode happen together so the next key cannot type over the
// selection.
const editorModeTransitions: Record<string, ModeName> = {
    visual_line_start: "editorvisualline",
    visual_delete: "input",
    visual_change: "insert",
    visual_line_change: "insert",
    open_below: "insert",
    open_above: "insert",
    operator_start: "editoroperator",
    operator_cancel: "input",
}

// Commands whose result is text for the unnamed register and clipboard.
const editorYankCommands = new Set(["visual_yank", "yank_to_line_end"])

export const EditorCmds = new Proxy(_EditorCmds, {
    get(target, property) {
        if (target[property]) {
            return (...args) => {
                if (
                    (document.activeElement as any).src ===
                    browser.runtime.getURL("static/commandline.html")
                ) {
                    return messageOwnTab(
                        "commandline_frame",
                        "editor_function",
                        [property].concat(args),
                    )
                }
                const editorArgs = property === "put_after" || property === "put_before"
                    ? unnamedRegister ? [unnamedRegister.text, unnamedRegister.linewise] : []
                    : args
                const result = _EditorCmds[property](DOM.getLastUsedInput(), ...editorArgs)
                const command = typeof property === "string" ? property : ""
                if (result && editorModeTransitions[command])
                    contentState.mode = editorModeTransitions[command]
                else if (command === "operator_apply" && result) {
                    if (typeof result === "object" && result.operator === "y")
                        return yank(result.text, result.linewise)
                    contentState.mode = result === "c" ? "insert" : "input"
                } else if (command === "visual_line_yank" && result !== null)
                    return yank(result, true)
                else if (editorYankCommands.has(command) && result !== null)
                    return yank(result, false)
                return result
            }
        }
        return target[property]
    },
})

addListener("editorfn_content", attributeCaller(EditorCmds))
