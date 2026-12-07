import {
    message,
    addListener,
    attributeCaller,
} from "@src/lib/messaging"
import * as DOM from "@src/lib/dom"
import {
    addContentStateChangedListener,
    contentState,
} from "@src/content/state_content"
import {
    vimCommandMeta,
    vimCommands,
} from "@src/lib/vim/commands"
import { dispatchSiteKey, siteKeyOnly } from "@src/lib/vim/sites"
import * as editormodes from "@src/parsers/editormodes"

let unnamedRegister: { text: string; linewise: boolean } | null = null

function yank(text: string, linewise: boolean) {
    unnamedRegister = { text, linewise }
    contentState.mode = "input"
    return message("excmd_background", "yank", text)
}

/** The `vim.*` command router: always target the page editor, carry the
 * unnamed register, and apply mode transitions and one-key captures. */
export const VimCmds = new Proxy(vimCommands, {
    get(target, property) {
        const command = typeof property === "string" ? property : ""
        if (!(command in target)) return (target as any)[property]
        return (...args) => {
            const meta = vimCommandMeta[command] || {}
            const editorArgs = meta.register
                ? unnamedRegister
                    ? [unnamedRegister.text, unnamedRegister.linewise]
                    : []
                : args
            const editor = DOM.getLastUsedInput()
            let result = (target as any)[command](editor, ...editorArgs)
            // A key-only site, such as Docs' accessibility surface, gets the
            // native equivalent when the DOM command declines. Both
            // conditions are required, so a transient decline on an ordinary
            // field never sends keys to the page.
            if (!result && meta.native && siteKeyOnly(editor)) {
                const native = typeof meta.native === "function"
                    ? meta.native(...args)
                    : meta.native
                if (native && dispatchSiteKey(editor, native)) result = true
            }
            if (result && meta.enter) {
                contentState.mode = meta.enter
            } else if (result && meta.arms) {
                // f/t/F/T/r: capture the next key as the character.
                editormodes.armChar("vim.char_apply")
                contentState.mode = "editorchar"
            } else if (meta.operator) {
                if (
                    result &&
                    typeof result === "object" &&
                    result.operator === "y"
                )
                    return yank(result.text, result.linewise)
                // The operator is over, succeeded or not: a failure must
                // leave the user where keys still work.
                contentState.mode = result === "c" ? "insert" : "input"
            } else if (meta.yank) {
                if (result !== null)
                    return yank(result, meta.yank === "linewise")
                if (meta.exit) contentState.mode = meta.exit
            } else if (meta.exit) {
                contentState.mode = meta.exit
            }
            return result
        }
    },
})

addListener("editorfn_vim", attributeCaller(VimCmds))

// Editor modes that own transient state clear it when the mode ends.
addContentStateChangedListener((property, oldMode, _oldValue, newValue) => {
    if (property === "mode" && oldMode !== newValue)
        editormodes.onModeExit(oldMode, newValue)
})
