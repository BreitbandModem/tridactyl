/** Operator state for the Vim editor layer: the pending d/c/y and the
 * shared finish step used by both motion and find operators. */

import {
    keepChangeCaret,
    rangeStartPoint,
    visual_delete,
    visual_yank,
} from "@src/lib/vim/visual"

/** The pending d/c/y operator per editor. */
const editorOperators = new WeakMap<HTMLElement, "d" | "c" | "y">()

/** Remember a pending operator for an editor. */
export function startOperator(e: HTMLElement, operator: "d" | "c" | "y") {
    editorOperators.set(e, operator)
}

/** The pending operator, or null when none is armed. */
export function pendingOperator(e: HTMLElement): "d" | "c" | "y" | null {
    return editorOperators.get(e) || null
}

/** Forget a pending operator without editing the field. */
export function cancelOperator(e: HTMLElement) {
    editorOperators.delete(e)
}

export interface YankResult {
    operator: "y"
    text: string
    linewise: boolean
}

/** Apply a pending operator whose motion has already selected its
 * range: yank it and restore the caret, or delete it (keeping the
 * change start for c). Consumes the operator on every path. */
export function applyOperatorSelection(
    e: HTMLElement,
    operator: "d" | "c" | "y",
    restore: () => void,
): "d" | "c" | YankResult | null {
    if (operator === "y") {
        const text = visual_yank(e)
        restore()
        cancelOperator(e)
        return text === null ? null : { operator: "y", text, linewise: false }
    }
    const changePoint = operator === "c" && e.isContentEditable ? rangeStartPoint(e) : null
    const deletion = visual_delete(e)
    if (!deletion) {
        cancelOperator(e)
        return null
    }
    if (changePoint) keepChangeCaret(e, changePoint, deletion)
    cancelOperator(e)
    return operator
}
