/** Metadata for the opt-in Vim editor command surface. The content proxy
 * uses it to turn a command result into a mode transition, a register
 * write, an armed character capture or a yank. */

import type { ModeName } from "@src/content/state_content"

/** How the editor command proxy treats one command. */
export interface CommandMeta {
    /**
     * Mode entered when the command succeeds. Selecting and entering the
     * mode happen together so the next key cannot type over the selection.
     */
    enter?: ModeName
    /** Mode entered once the command has run, succeeded or not: it ends a
     * mode that blocks unmapped keys, so a failure cannot strand the user. */
    exit?: ModeName
    /** Wait for one captured character after the command succeeds (f/t/r). */
    arms?: boolean
    /** Finish a d/c/y operator: the result is an operator outcome, not a
     * plain command, so the proxy switches mode and stores yanks. */
    operator?: boolean
    /** Take the unnamed register as the arguments, ignoring any given. */
    register?: boolean
    /** Return text for the unnamed register: charwise or linewise. */
    yank?: "charwise" | "linewise"
    /** Run against the page's editor even while the commandline is focused:
     * the / and ? prompts execute from there, where no page state exists. */
    pageSearch?: boolean
}

export const editorCommandMeta: Record<string, CommandMeta> = {
    // Mode transitions.
    visual_line_start: { enter: "editorvisualline" },
    open_below: { enter: "insert" },
    open_above: { enter: "insert" },
    operator_start: { enter: "editoroperator" },
    operator_cancel: { enter: "input" },
    vim_char_cancel: { enter: "input" },
    vim_find: { arms: true },
    vim_till: { arms: true },
    vim_find_backward: { arms: true },
    vim_till_backward: { arms: true },
    vim_replace: { arms: true },
    visual_delete: { exit: "input" },
    visual_change: { exit: "insert" },
    visual_line_change: { exit: "insert" },
    visual_put: { exit: "input", register: true },
    visual_line_put: { exit: "input", register: true },
    visual_indent: { exit: "input" },
    visual_outdent: { exit: "input" },
    visual_line_indent: { exit: "input" },
    visual_line_outdent: { exit: "input" },
    vim_char_apply: { operator: true },
    operator_apply: { operator: true },
    // Registers.
    put_after: { register: true },
    put_before: { register: true },
    visual_yank: { yank: "charwise", exit: "input" },
    visual_line_yank: { yank: "linewise", exit: "input" },
    yank_to_line_end: { yank: "charwise" },
    // Search.
    editor_search: { pageSearch: true },
    editor_search_backward: { pageSearch: true },
    editor_search_next: { pageSearch: true },
    editor_search_previous: { pageSearch: true },
    editor_search_word_forward: { pageSearch: true },
    editor_search_word_backward: { pageSearch: true },
}
