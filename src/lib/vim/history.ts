/** Native editor history commands for the opt-in Vim editor layer.
 * Re-exported by `editor.ts`. */

/** Use the focused editor's native undo history. */
export function undo(e: HTMLElement): boolean {
    if (!e || (e !== e.ownerDocument.activeElement && !e.contains(e.ownerDocument.activeElement)))
        return false
    return e.ownerDocument.execCommand("undo")
}

/** Reapply an edit from the focused editor's native undo history. */
export function redo(e: HTMLElement): boolean {
    if (!e || (e !== e.ownerDocument.activeElement && !e.contains(e.ownerDocument.activeElement)))
        return false
    return e.ownerDocument.execCommand("redo")
}
