import {
    messageOwnTab,
    message,
    addListener,
    attributeCaller,
} from "@src/lib/messaging"
import * as DOM from "@src/lib/dom"
import * as _EditorCmds from "@src/lib/editor"
import { contentState } from "@src/content/state_content"

let unnamedRegister: { text: string; linewise: boolean } | null = null

function yank(text: string, linewise: boolean) {
    unnamedRegister = { text, linewise }
    contentState.mode = "input"
    return message("excmd_background", "yank", text)
}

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
                // Select and enter the mode together so the next key cannot type over the selection.
                if (property === "visual_line_start" && result)
                    contentState.mode = "editorvisualline"
                else if (property === "visual_delete" && result)
                    contentState.mode = "input"
                else if (
                    (property === "visual_change" || property === "visual_line_change") &&
                    result
                )
                    contentState.mode = "insert"
                else if ((property === "open_below" || property === "open_above") && result)
                    contentState.mode = "insert"
                else if (property === "operator_start" && result)
                    contentState.mode = "editoroperator"
                else if (property === "operator_cancel" && result)
                    contentState.mode = "input"
                else if (property === "operator_apply" && result) {
                    if (typeof result === "object" && result.operator === "y")
                        return yank(result.text, result.linewise)
                    contentState.mode = result === "c" ? "insert" : "input"
                } else if (property === "visual_yank" && result !== null)
                    return yank(result, false)
                else if (property === "visual_line_yank" && result !== null)
                    return yank(result, true)
                else if (property === "yank_to_line_end" && result !== null)
                    return yank(result, false)
                return result
            }
        }
        return target[property]
    },
})

addListener("editorfn_content", attributeCaller(EditorCmds))
