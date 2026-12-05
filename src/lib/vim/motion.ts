/** Caret motions for the opt-in Vim editor layer: character and line
 * moves that keep the browser's own rich-text caret, plus the block-model
 * motions shared with visual mode. Re-exported by `editor.ts`. */

import { applyToElem } from "@src/lib/editor_utils"
import { inputCaret } from "@src/lib/vim/caret"
import { motionTarget, vimMotions, vimWordTarget } from "@src/lib/vim/text"
import {
    blockCaret,
    blockMotionTarget,
    blockWordStartTarget,
    setBlockCaret,
} from "@src/lib/vim/dom"

export function vim_motion(e: HTMLElement, motion?: string): boolean {
    if (!e || !motion || !vimMotions.has(motion)) return false
    if (e.isContentEditable) {
        const model = blockCaret(e)
        if (!model) return false
        const point = blockMotionTarget(e, model, motion)
        if (point === null ||
            (point.block === model.block && point.offset === model.textOffset))
            return false
        return setBlockCaret(e, point)
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const caret = inputCaret(input)
        const target = motionTarget(input.value, caret, motion)
        if (target === null || target === caret) return false
        input.setSelectionRange(target, target)
        return true
    })
}

// Vim's lowercase word: letters/digits/underscore or a punctuation run.
function moveWordStart(e: HTMLElement, direction: "forward" | "backward"): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const model = blockCaret(e)
        if (!model) return false
        const point = blockWordStartTarget(e, model, direction)
        return point ? setBlockCaret(e, point) : false
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const caret = inputCaret(input)
        const target = vimWordTarget(input.value, caret, direction)
        if (target === caret) return false
        input.setSelectionRange(target, target)
        return true
    })
}

/** Move to the start of the next word, as in Vim's `w`. */
export const vim_forward_word = (e: HTMLElement) =>
    moveWordStart(e, "forward")

/** Move to the start of this or the preceding word, as in Vim's `b`. */
export const vim_backward_word = (e: HTMLElement) =>
    moveWordStart(e, "backward")

/** Move the browser's own caret in a rich-text field, or the plain
 * selection in an input/textarea. */
function moveCaret(
    e: HTMLElement,
    direction: "forward" | "backward",
    granularity: "character" | "line",
    plain: (input: HTMLInputElement | HTMLTextAreaElement) => boolean,
): boolean {
    if (!e?.isContentEditable) return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement))
            return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        return plain(input)
    })
    const selection = e.ownerDocument.getSelection()
    if (!selection?.anchorNode || !e.contains(selection.anchorNode)) return false
    const node = selection.anchorNode
    const offset = selection.anchorOffset
    selection.modify("move", direction, granularity)
    if (!selection.anchorNode || !e.contains(selection.anchorNode))
        selection.setBaseAndExtent(node, offset, node, offset)
    return true
}

const forwardChar = (
    input: HTMLInputElement | HTMLTextAreaElement,
): boolean => {
    const target = Math.min(inputCaret(input) + 1, input.value.length)
    input.setSelectionRange(target, target)
    return true
}

const backwardChar = (
    input: HTMLInputElement | HTMLTextAreaElement,
): boolean => {
    const target = Math.max(inputCaret(input) - 1, 0)
    input.setSelectionRange(target, target)
    return true
}

const previousLine = (
    input: HTMLInputElement | HTMLTextAreaElement,
): boolean => {
    const text = input.value
    const caret = inputCaret(input)
    const leftNewLinePos = text.slice(0, caret).lastIndexOf("\n")
    let position: number
    if (leftNewLinePos === -1) {
        position = caret
    } else {
        const width = caret - leftNewLinePos
        const previousLeftNewLinePos = text.slice(0, leftNewLinePos).lastIndexOf("\n")
        position = previousLeftNewLinePos + width < leftNewLinePos
            ? previousLeftNewLinePos + width
            : leftNewLinePos
    }
    input.setSelectionRange(position, position)
    return true
}

const nextLine = (
    input: HTMLInputElement | HTMLTextAreaElement,
): boolean => {
    const text = input.value
    const caret = inputCaret(input)
    const leftNewLinePos = text.slice(0, caret).lastIndexOf("\n")
    const width = leftNewLinePos !== -1 ? caret - leftNewLinePos : caret + 1
    const rightNewLinePos = text.indexOf("\n", caret)
    let position: number
    if (rightNewLinePos === -1) {
        position = caret
    } else {
        const nextRightNewLinePos = text.indexOf("\n", rightNewLinePos + 1)
        position = nextRightNewLinePos === -1 || rightNewLinePos + width < nextRightNewLinePos
            ? rightNewLinePos + width
            : nextRightNewLinePos
    }
    position = Math.min(position, text.length)
    input.setSelectionRange(position, position)
    return true
}

/** Move one character to the right, as in Vim's `l`. */
export const vim_forward_char = (e: HTMLElement) =>
    moveCaret(e, "forward", "character", forwardChar)

/** Move one character to the left, as in Vim's `h`. */
export const vim_backward_char = (e: HTMLElement) =>
    moveCaret(e, "backward", "character", backwardChar)

/** Move to the next logical line at the same column, as in Vim's `j`. */
export const vim_next_line = (e: HTMLElement) =>
    moveCaret(e, "forward", "line", nextLine)

/** Move to the previous logical line at the same column, as in Vim's `k`. */
export const vim_previous_line = (e: HTMLElement) =>
    moveCaret(e, "backward", "line", previousLine)
