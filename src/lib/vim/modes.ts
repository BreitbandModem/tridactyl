/** Editor-Vim mode knowledge: which modes are field modes, how the
 * status ring chooses its colour, the default mode maps, and which keys
 * the editor modes consume. Keeping these here leaves the core config
 * and content modules with only a reference to the Vim layer. */

import type { MinimalKey } from "@src/lib/keyseq"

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

/** The command that leaves operator-pending mode and clears its state. */
export const editorOperatorCancelCommand = "text.operator_cancel"

/** The command that leaves one-character capture mode. */
export const editorCharCancelCommand = "text.vim_char_cancel"

const editorModifierKeys = new Set([
    "Control",
    "Meta",
    "Alt",
    "Shift",
    "AltGraph",
    "OS",
])

/** A keydown that is a real key rather than a keyup or a bare modifier.
 * Bare modifiers must not abort a pending operator: Shift is pressed
 * before uppercase motions such as E or $. */
export function isEditorKeyDown(key: MinimalKey): boolean {
    return !key.keyup && !editorModifierKeys.has(key.key)
}

/** A key that would edit text if it reached the page. The Vim modes
 * swallow these when they are unmapped, so they cannot type or delete
 * behind the mode's back. */
export function isEditorBlockableKey(key: MinimalKey): boolean {
    return isEditorKeyDown(key) &&
        !key.ctrlKey && !key.altKey && !key.metaKey &&
        (key.isPrintable() ||
            ["Backspace", "Delete", "Enter"].includes(key.key))
}

/** The mode the status indicator should show for the current focus:
 * a field editor that is not a Vim mode still reads as insert, and an
 * insert state without an editable field reads as normal. */
export function effectiveEditorMode(mode: string, textEditable: boolean): string {
    if (textEditable && mode !== "ignore" && !isEditorFieldMode(mode))
        return "insert"
    if (mode === "insert" && !textEditable) return "normal"
    return mode
}

/** Publish the field mode the theme colours the focused editor ring
 * with, or clear it when the indicator is hidden or not a field mode. */
export function syncEditorFieldMode(effectiveMode: string, visible: boolean) {
    if (visible && (effectiveMode === "insert" || isEditorFieldMode(effectiveMode)))
        document.documentElement.dataset.tridactylFieldMode = effectiveMode
    else delete document.documentElement.dataset.tridactylFieldMode
}

/** Default visual-mode maps. */
export const editorVisualMaps: Record<string, string> = {
        // Leaving the mode deselects: the caret lands on the selection's
        // own end, as in Vim.
        "<Escape>": "composite text.visual_deselect ; mode input",
        "<C-[>": "composite text.visual_deselect ; mode input",
        h: "text.visual_backward_char",
        j: "text.visual_next_line",
        k: "text.visual_previous_line",
        l: "text.visual_forward_char",
        o: "text.visual_swap_ends",
        w: "text.visual_forward_word",
        b: "text.visual_backward_word",
        e: "text.visual_motion word_end",
        E: "text.visual_motion big_word_end",
        ge: "text.visual_motion backward_word_end",
        gE: "text.visual_motion backward_big_word_end",
        "0": "text.visual_motion line_start",
        "^": "text.visual_motion line_first_nonblank",
        _: "text.visual_motion line_first_nonblank",
        $: "text.visual_motion line_end",
        "%": "text.visual_motion matching_bracket",
        "{": "text.visual_motion previous_paragraph",
        "}": "text.visual_motion next_paragraph",
        gg: "text.visual_motion document_start",
        G: "text.visual_motion document_end",
        "<C-u>": "text.visual_motion half_page_up",
        "<C-d>": "text.visual_motion half_page_down",
        d: "text.visual_delete",
        x: "text.visual_delete",
        c: "text.visual_change",
        y: "text.visual_yank",
        p: "text.visual_put",
        "i\"": "text.visual_inside_quotes",
        "a\"": "text.visual_around_quotes",
        "i'": "text.visual_inside_single_quotes",
        "a'": "text.visual_around_single_quotes",
        "i`": "text.visual_inside_backticks",
        "a`": "text.visual_around_backticks",
        "i(": "text.visual_inside_parens",
        "a(": "text.visual_around_parens",
        ib: "text.visual_inside_brackets",
        ab: "text.visual_around_brackets",
        iw: "text.visual_inside_word",
        aw: "text.visual_around_word",
        iW: "text.visual_inside_big_word",
        aW: "text.visual_around_big_word",
        ">": "text.visual_indent",
        "<": "text.visual_outdent",
    }

/** Default visual-line maps. */
export const editorVisualLineMaps: Record<string, string> = {
        // Leaving the mode deselects into the focus line's start: the
        // block-range selection has no text-level caret of its own.
        "<Escape>": "composite text.visual_line_deselect ; mode input",
        "<C-[>": "composite text.visual_line_deselect ; mode input",
        j: "text.visual_line_next",
        k: "text.visual_line_previous",
        o: "text.visual_line_swap_ends",
        d: "text.visual_delete",
        x: "text.visual_delete",
        c: "text.visual_line_change",
        y: "text.visual_line_yank",
        p: "text.visual_line_put",
        ">": "text.visual_line_indent",
        "<": "text.visual_line_outdent",
    }

/** Default operator-pending maps. */
export const editorOperatorMaps: Record<string, string> = {
        "<Escape>": "text.operator_cancel",
        "<C-[>": "text.operator_cancel",
        w: "text.operator_apply w",
        b: "text.operator_apply b",
        e: "text.operator_apply word_end",
        E: "text.operator_apply big_word_end",
        ge: "text.operator_apply backward_word_end",
        gE: "text.operator_apply backward_big_word_end",
        "0": "text.operator_apply line_start",
        "^": "text.operator_apply line_first_nonblank",
        _: "text.operator_apply line_first_nonblank",
        $: "text.operator_apply line_end",
        "%": "text.operator_apply matching_bracket",
        "{": "text.operator_apply previous_paragraph",
        "}": "text.operator_apply next_paragraph",
        gg: "text.operator_apply document_start",
        G: "text.operator_apply document_end",
        "<C-u>": "text.operator_apply half_page_up",
        "<C-d>": "text.operator_apply half_page_down",
        f: "text.vim_find",
        t: "text.vim_till",
        F: "text.vim_find_backward",
        T: "text.vim_till_backward",
        d: "text.operator_apply line",
        c: "text.operator_apply line",
        "i(": "text.operator_apply inside_parens",
        "a(": "text.operator_apply around_parens",
        ib: "text.operator_apply inside_brackets",
        ab: "text.operator_apply around_brackets",
        "i\"": "text.operator_apply inside_quotes",
        "a\"": "text.operator_apply around_quotes",
        "i'": "text.operator_apply inside_single_quotes",
        "a'": "text.operator_apply around_single_quotes",
        "i`": "text.operator_apply inside_backticks",
        "a`": "text.operator_apply around_backticks",
        iw: "text.operator_apply inside_word",
        aw: "text.operator_apply around_word",
        iW: "text.operator_apply inside_big_word",
        aW: "text.operator_apply around_big_word",
        y: "text.operator_apply line",
    }
