import {
    messageOwnTab,
    message,
    addListener,
    attributeCaller,
} from "@src/lib/messaging"
import * as DOM from "@src/lib/dom"
import * as _EditorCmds from "@src/lib/editor"
import { contentState, ModeName } from "@src/content/state_content"
import * as editorcharmode from "@src/parsers/editorcharmode"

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
    open_below: "insert",
    open_above: "insert",
    operator_start: "editoroperator",
    operator_cancel: "input",
    vim_char_cancel: "input",
}

// Editor commands that, on success, wait for one captured character.
const editorCharArms = new Set([
    "vim_find",
    "vim_till",
    "vim_find_backward",
    "vim_till_backward",
    "vim_replace",
])

// Commands that END a mode that blocks unmapped keys. They end it whether
// they succeed or not: a failed delete or yank edits nothing, but the mode
// that captured the key must not outlive the key meant to finish it, or
// the user is stranded until Escape.
const editorExitTransitions: Record<string, ModeName> = {
    visual_delete: "input",
    visual_change: "insert",
    visual_line_change: "insert",
    visual_put: "input",
    visual_line_put: "input",
    visual_indent: "input",
    visual_outdent: "input",
    visual_line_indent: "input",
    visual_line_outdent: "input",
    vim_char_apply: "input",
}

// Commands whose result is text for the unnamed register and clipboard.
const editorYankCommands = new Set(["visual_yank", "yank_to_line_end"])

// Commands that paste the unnamed register.
const editorPutCommands = new Set([
    "put_after",
    "put_before",
    "visual_put",
    "visual_line_put",
])

// Search commands run against the page's editor even while the
// commandline is focused: the / and ? prompts execute them from there,
// and the commandline frame has none of the page's editor state.
const editorSearchCommands = new Set([
    "editor_search",
    "editor_search_backward",
    "editor_search_next",
    "editor_search_previous",
    "editor_search_word_forward",
    "editor_search_word_backward",
])

export const EditorCmds = new Proxy(_EditorCmds, {
    get(target, property) {
        if (target[property]) {
            return (...args) => {
                const command = typeof property === "string" ? property : ""
                if (
                    !editorSearchCommands.has(command) &&
                    (document.activeElement as any).src ===
                        browser.runtime.getURL("static/commandline.html")
                ) {
                    return messageOwnTab(
                        "commandline_frame",
                        "editor_function",
                        [property].concat(args),
                    )
                }
                const editorArgs = editorPutCommands.has(command)
                    ? unnamedRegister ? [unnamedRegister.text, unnamedRegister.linewise] : []
                    : args
                const result = _EditorCmds[property](DOM.getLastUsedInput(), ...editorArgs)
                if (result && editorModeTransitions[command])
                    contentState.mode = editorModeTransitions[command]
                else if (result && editorCharArms.has(command)) {
                    // f/t/F/T/r: capture the next key as the character.
                    editorcharmode.arm("text.vim_char_apply")
                    contentState.mode = "editorchar"
                } else if (command === "operator_apply") {
                    if (result && typeof result === "object" && result.operator === "y")
                        return yank(result.text, result.linewise)
                    // The operator is over, succeeded or not: a failure
                    // must leave the user where keys still work.
                    contentState.mode = result === "c" ? "insert" : "input"
                } else if (command === "visual_line_yank") {
                    if (result !== null) return yank(result, true)
                    contentState.mode = "input"
                } else if (editorYankCommands.has(command)) {
                    if (result !== null) return yank(result, false)
                    // A failed visual_yank ends visual mode like a failed
                    // delete; yank_to_line_end runs in input mode and
                    // changes nothing on failure.
                    if (command === "visual_yank") contentState.mode = "input"
                } else if (editorExitTransitions[command])
                    contentState.mode = editorExitTransitions[command]
                return result
            }
        }
        return target[property]
    },
})

addListener("editorfn_content", attributeCaller(EditorCmds))
