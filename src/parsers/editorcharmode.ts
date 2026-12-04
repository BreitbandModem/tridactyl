/** Parser for the editor's one-character capture mode: f/t/F/T/r arm a
 * pending command from input mode, the next printable key becomes its
 * character argument, and anything else - Escape, Enter, arrows -
 * cancels back to input mode. */

import { contentState } from "@src/content/state_content"
import { MinimalKey } from "@src/lib/keyseq"

/** The text.* command to run with the captured character, without
 * arguments. Set by the arming editor command before switching the
 * mode here. */
let pendingCommand = ""

/** Arm the capture from an editor command. The proxy switches the mode
 * once the arming command reports success. */
export function arm(command: string) {
    pendingCommand = command
    contentState.mode = "editorchar"
}

export function cancel() {
    pendingCommand = ""
}

/** A key event that is not the character: return to input mode by
 * running the cancellation command. */
const cancelResponse = () => {
    cancel()
    return {
        keys: [],
        exstr: "text.vim_char_cancel",
        isMatch: true,
    }
}

export function parser(keys: MinimalKey[]) {
    const key = keys[0]
    if (!key) return { keys: [], exstr: "", isMatch: false }
    // Modifier keydowns (Shift for uppercase targets) are not keys.
    if (key.keyup || key.repeat ||
        ["Shift", "Control", "Alt", "Meta"].includes(key.key))
        return { keys: [], exstr: "", isMatch: false }
    // The character: pass it to the pending command as a code point so
    // spaces, quotes and < can be captured like any other character.
    if (key.isPrintable() && !key.ctrlKey && !key.altKey && !key.metaKey) {
        const command = pendingCommand
        cancel()
        return {
            keys: [],
            exstr: `${command} ${key.key.codePointAt(0)}`,
            isMatch: true,
        }
    }
    return cancelResponse()
}
