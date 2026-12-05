import {
    messageOwnTab,
    message,
    addListener,
    attributeCaller,
} from "@src/lib/messaging"
import * as DOM from "@src/lib/dom"
import * as _EditorCmds from "@src/lib/editor"
import {
    addContentStateChangedListener,
    contentState,
} from "@src/content/state_content"
import { editorCommandMeta } from "@src/lib/vim/commands"
import * as editormodes from "@src/parsers/editormodes"

let unnamedRegister: { text: string; linewise: boolean } | null = null

function yank(text: string, linewise: boolean) {
    unnamedRegister = { text, linewise }
    contentState.mode = "input"
    return message("excmd_background", "yank", text)
}

export const EditorCmds = new Proxy(_EditorCmds, {
    get(target, property) {
        if (!target[property]) return target[property]
        return (...args) => {
            const command = typeof property === "string" ? property : ""
            const meta = editorCommandMeta[command] || {}
            if (
                !meta.pageSearch &&
                (document.activeElement as any).src ===
                    browser.runtime.getURL("static/commandline.html")
            ) {
                return messageOwnTab(
                    "commandline_frame",
                    "editor_function",
                    [property].concat(args),
                )
            }
            const editorArgs = meta.register
                ? unnamedRegister
                    ? [unnamedRegister.text, unnamedRegister.linewise]
                    : []
                : args
            const result = _EditorCmds[property](DOM.getLastUsedInput(), ...editorArgs)
            if (result && meta.enter) {
                contentState.mode = meta.enter
            } else if (result && meta.arms) {
                // f/t/F/T/r: capture the next key as the character.
                editormodes.armChar("text.vim_char_apply")
                contentState.mode = "editorchar"
            } else if (meta.operator) {
                if (result && typeof result === "object" && result.operator === "y")
                    return yank(result.text, result.linewise)
                // The operator is over, succeeded or not: a failure must
                // leave the user where keys still work.
                contentState.mode = result === "c" ? "insert" : "input"
            } else if (meta.yank) {
                if (result !== null) return yank(result, meta.yank === "linewise")
                if (meta.exit) contentState.mode = meta.exit
            } else if (meta.exit) {
                contentState.mode = meta.exit
            }
            return result
        }
    },
})

addListener("editorfn_content", attributeCaller(EditorCmds))

// Editor modes that own transient state clear it when the mode ends.
addContentStateChangedListener((property, oldMode, _oldValue, newValue) => {
    if (property === "mode" && oldMode !== newValue)
        editormodes.onModeExit(oldMode, newValue)
})
