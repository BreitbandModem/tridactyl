/** Parsers for the opt-in Vim editor modes. They wrap the generic keymap
 * parser so the content controller stays unaware of editor policy:
 * unmapped editing keys are swallowed, and operator-pending cancels on
 * any key that cannot extend it. */

import { contentState } from "@src/content/state_content"
import * as config from "@src/lib/config"
import type { MinimalKey, ParserResponse } from "@src/lib/keyseq"
import {
    editorCharCancelCommand,
    editorOperatorCancelCommand,
    isEditorBlockableKey,
    isEditorKeyDown,
} from "@src/lib/vim/modes"
import { cancelOperator } from "@src/lib/vim/operator"
import * as generic from "./genericmode"

function lastKey(keys: MinimalKey[]): MinimalKey | undefined {
    return keys[keys.length - 1]
}

/** Consume an unmapped editing key so it cannot type into the field.
 * Prefixes stay in the parser's buffer; the controller only needs to
 * know that the key was consumed. */
function blockUnmapped(
    response: ParserResponse,
    keys: MinimalKey[],
    enabled: boolean,
): ParserResponse {
    if (response.isMatch || !enabled) return response
    const key = lastKey(keys)
    if (!key || !isEditorBlockableKey(key)) return response
    return { ...response, isMatch: true }
}

export function input(
    keys: MinimalKey[],
    allowNumericPrefix: boolean,
): ParserResponse {
    return blockUnmapped(
        generic.parser("inputmaps", keys, allowNumericPrefix),
        keys,
        config.get("inputmodeblockunmapped") === "true",
    )
}

export function visual(maps: string, keys: MinimalKey[]): ParserResponse {
    return blockUnmapped(generic.parser(maps, keys, false), keys, true)
}

export function operator(keys: MinimalKey[]): ParserResponse {
    const response = generic.parser("editoroperatormaps", keys, false)
    if (response.isMatch) return response

    const key = lastKey(keys)
    // Bare modifiers and keyups are not operator input.
    if (!key || !isEditorKeyDown(key)) return response

    // A prefix (g, i, a, ...): keep it buffered and consume the key.
    if (response.keys?.length) return { ...response, isMatch: true }

    // Any other key is a dead end. Vim cancels the operator; block the
    // key only when it would otherwise edit text. Navigation keys cancel
    // too but still reach the page, so pressing one never strands the
    // user in the invisible pending state.
    return {
        keys: [],
        exstr: editorOperatorCancelCommand,
        isMatch: isEditorBlockableKey(key),
    }
}

/** The vim.* command waiting for a captured character (f/t/F/T/r). */
let pendingCharCommand = ""

/** Arm the one-character capture from the editor command proxy. The
 * proxy switches to editorchar after the arming command succeeds. */
export function armChar(command: string) {
    pendingCharCommand = command
    contentState.mode = "editorchar"
}

export function cancelChar() {
    pendingCharCommand = ""
}

/** Clear the transient state owned by a mode that has just ended.
 * Operator-pending may hand over to the character capture for dfx/ctx;
 * that transition must keep the operator. */
export function onModeExit(mode: string, nextMode: string) {
    if (mode === "editoroperator" && nextMode !== "editorchar")
        cancelOperator()
    else if (mode === "editorchar") {
        cancelChar()
        // A capture entered by dfx belongs to its operator. Leaving the
        // capture without applying it must not leave that operator pending.
        cancelOperator()
    }
}

/** Capture one character for the armed command. A real key is consumed:
 * printable characters become the command's argument; any other key
 * cancels. Bare modifiers, keyups and repeats are not keys. */
export function charParser(keys: MinimalKey[]): ParserResponse {
    const key = keys[0]
    if (!key) return { keys: [], exstr: "", isMatch: false }
    if (!isEditorKeyDown(key) || key.repeat)
        return { keys: [], exstr: "", isMatch: false }
    if (!pendingCharCommand) {
        cancelChar()
        return { keys: [], exstr: editorCharCancelCommand, isMatch: true }
    }
    if (key.isPrintable() && !key.ctrlKey && !key.altKey && !key.metaKey) {
        const command = pendingCharCommand
        cancelChar()
        return {
            keys: [],
            exstr: `${command} ${key.key.codePointAt(0)}`,
            isMatch: true,
        }
    }
    cancelChar()
    return { keys: [], exstr: editorCharCancelCommand, isMatch: true }
}
