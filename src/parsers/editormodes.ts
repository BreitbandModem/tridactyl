/** Parsers for the opt-in Vim editor modes. They wrap the generic keymap
 * parser so the content controller stays unaware of editor policy:
 * unmapped editing keys are swallowed, and operator-pending cancels on
 * any key that cannot extend it. */

import * as config from "@src/lib/config"
import type { MinimalKey, ParserResponse } from "@src/lib/keyseq"
import {
    editorOperatorCancelCommand,
    isEditorBlockableKey,
    isEditorKeyDown,
} from "@src/lib/vim/modes"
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
