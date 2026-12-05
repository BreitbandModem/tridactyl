/** # Editor Functions
 *
 * This file contains functions to manipulate the content of textareas/input fields/contenteditable elements.
 *
 * If you want to bind them to keyboard shortcuts, be sure to prefix them with "text.". For example, if you want to bind control-a to `beginning_of_line` in all modes, use:
 *
 * ```
 * bind --mode=ex <C-a> text.beginning_of_line
 * bind --mode=input <C-a> text.beginning_of_line
 * bind --mode=insert <C-a> text.beginning_of_line
 * ```
 *
 * Also keep in mind that if you want to bind something in insert mode, you'll probably also want to bind it in input mode (insert mode is entered by clicking on text areas while input mode is entered by using `gi`).
 *
 * If you're looking for command-line only functions, go [there](/static/docs/modules/_src_commandline_frame_.html).
 *
 * Contrary to the main tridactyl help page, this one doesn't tell you whether a specific function is bound to something. For now, you'll have to make do with with `:bind` and `:viewconfig`.
 *
 * @packageDocumentation
 */
/** ignore this line */

import {
    applyToElem,
    wrap_input,
    needs_text,
    getWordBoundaries,
    wordAfterPos,
    rot13_helper,
    jumble_helper
} from "@src/lib/editor_utils"
import {
    TextPair,
    bracketPair,
    changeWordTarget,
    lineBounds,
    lineStarts,
    motionTarget,
    parenPair,
    quotePair,
    searchWrapIndex,
    vimFindTarget,
    vimMotions,
    vimWordTarget,
    visualLinePosition,
    wordTextBounds,
} from "@src/lib/editor_text"
import {
    blockBoundary,
    blockCaret,
    blockIsEmpty,
    blockMotionTarget,
    blockPointToDom,
    blockWordStartTarget,
    BlockPoint,
    buildBlockText,
    caretBlock,
    deleteRichSelection,
    dispatchSyntheticKey,
    editorBlocks,
    editorTextModel,
    firstEditorBlock,
    globalPointToDom,
    isPlaceholderText,
    lastEditorBlock,
    lineUnit,
    previousLineBlock,
    setBlockCaret,
    unitContentEnd,
    unitIsEmpty,
} from "@src/lib/editor_dom"

/**
 * Behaves like readline's [delete_char](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC14), i.e. deletes the character to the right of the caret.
 **/
export const delete_char = wrap_input(
    needs_text((text, selectionStart, selectionEnd) => {
        if (selectionStart !== selectionEnd) {
            // If the user selected text, then we need to delete that instead of a single char
            text =
                text.substring(0, selectionStart) + text.substring(selectionEnd)
        } else {
            text =
                text.substring(0, selectionStart) +
                text.substring(selectionStart + 1)
        }
        return [text, selectionStart, null]
    }),
)

/**
 * Behaves like readline's [delete_backward_char](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC14), i.e. deletes the character to the left of the caret.
 **/
export const delete_backward_char = wrap_input(
    needs_text((text, selectionStart, selectionEnd) => {
        if (selectionStart !== selectionEnd) {
            text =
                text.substring(0, selectionStart) + text.substring(selectionEnd)
        } else {
            text =
                text.substring(0, selectionStart - 1) +
                text.substring(selectionStart)
        }
        selectionStart -= 1
        return [text, selectionStart, null]
    }),
)

/**
 * Behaves like readline's [tab_insert](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC14), i.e. inserts a tab character to the left of the caret.
 **/
export const tab_insert = wrap_input((text, selectionStart, selectionEnd) => {
    if (selectionStart !== selectionEnd) {
        text =
            text.substring(0, selectionStart) +
            "\t" +
            text.substring(selectionEnd)
    } else {
        text =
            text.substring(0, selectionStart) +
            "\t" +
            text.substring(selectionStart)
    }
    selectionStart += 1
    return [text, selectionStart, null]
})

/**
 * Behaves like readline's [transpose_chars](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC14), i.e. transposes the character to the left of the caret with the character to the right of the caret and then moves the caret one character to the right. If there are no characters to the right or to the left of the caret, uses the two characters the closest to the caret.
 **/
export const transpose_chars = wrap_input(
    (text, selectionStart) => {
        if (text.length < 2) return [null, null, null]

        const eolChars = ["\n", "\r"]

        // When at the beginning of the text or line,
        // transpose the first and second characters
        if (selectionStart === 0) selectionStart = 1
        else if (eolChars.includes(text.charAt(selectionStart-1))) {
            selectionStart += 1
        }

        // When at the end of the text or line,
        // transpose the last and second-to-last characters
        if (selectionStart >= text.length) selectionStart = text.length - 1
        else if (eolChars.includes(text.charAt(selectionStart))) {
            selectionStart -= 1
        }

        text =
            text.substring(0, selectionStart - 1) +
            text.substring(selectionStart, selectionStart + 1) +
            text.substring(selectionStart - 1, selectionStart) +
            text.substring(selectionStart + 1)
        selectionStart += 1
        return [text, selectionStart, null]
    },
)

/** @hidden
 * Applies a function to the word the caret is in, or to the next word if the caret is not in a word, or to the previous word if the current word is empty.
 */
function applyWord(
    text: string,
    selectionStart,
    selectionEnd,
    fn: (s: string) => string,
): [string, number, number] {
    if (text.length === 0) return [null, null, null]
    // If the caret is at the end of the text, move it just before the last character
    if (selectionStart >= text.length) {
        selectionStart = text.length - 1
    }
    const boundaries = getWordBoundaries(text, selectionStart, false)
    const beginning =
        text.substring(0, boundaries[0]) +
        fn(text.substring(boundaries[0], boundaries[1]))
    text = beginning + text.substring(boundaries[1])
    selectionStart = beginning.length + 1
    return [text, selectionStart, null]
}

/**
 * Behaves like readline's [transpose_words](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC14). Basically equivalent to [[im_transpose_chars]], but using words as defined by the wordpattern setting.
 **/
export const transpose_words = wrap_input(
    needs_text((text, selectionStart) => {
        if (selectionStart >= text.length) {
            selectionStart = text.length - 1
        }
        // Find the word the caret is in
        let firstBoundaries = getWordBoundaries(text, selectionStart, false)
        let secondBoundaries = firstBoundaries
        // If there is a word after the word the caret is in, use it for the transselectionStartition, otherwise use the word before it
        const nextWord = wordAfterPos(text, firstBoundaries[1])
        if (nextWord > -1) {
            secondBoundaries = getWordBoundaries(text, nextWord, false)
        } else {
            firstBoundaries = getWordBoundaries(
                text,
                firstBoundaries[0] - 1,
                true,
            )
        }
        const firstWord = text.substring(firstBoundaries[0], firstBoundaries[1])
        const secondWord = text.substring(
            secondBoundaries[0],
            secondBoundaries[1],
        )
        const beginning =
            text.substring(0, firstBoundaries[0]) +
            secondWord +
            text.substring(firstBoundaries[1], secondBoundaries[0])
        selectionStart = beginning.length
        return [
            beginning + firstWord + text.substring(secondBoundaries[1]),
            selectionStart,
            null,
        ]
    }),
)

/**
 * Behaves like readline's [upcase_word](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC14). Makes the word the caret is in uppercase.
 **/
export const upcase_word = wrap_input(
    needs_text((text, selectionStart, selectionEnd) =>
        applyWord(text, selectionStart, selectionEnd, word =>
            word.toUpperCase(),
        ),
    ),
)

/**
 * Behaves like readline's [downcase_word](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC14). Makes the word the caret is in lowercase.
 **/
export const downcase_word = wrap_input(
    needs_text((text, selectionStart, selectionEnd) =>
        applyWord(text, selectionStart, selectionEnd, word =>
            word.toLowerCase(),
        ),
    ),
)

/**
 * Behaves like readline's [capitalize_word](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC14). Makes the initial character of the word the caret is in uppercase.
 **/
export const capitalize_word = wrap_input(
    needs_text((text, selectionStart, selectionEnd) =>
        applyWord(
            text,
            selectionStart,
            selectionEnd,
            word => word[0].toUpperCase() + word.substring(1),
        ),
    ),
)

/**
 * Behaves like readline's [kill_line](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC15), i.e. deletes every character to the right of the caret until reaching either the end of the text or the newline character (\n).
 **/
export const kill_line = wrap_input(
    needs_text((text, selectionStart) => {
        let newLine = text.substring(selectionStart).search("\n")
        if (newLine !== -1) {
            // If the caret is right before the newline, kill the newline
            if (newLine === 0) newLine = 1
            text =
                text.substring(0, selectionStart) +
                text.substring(selectionStart + newLine)
        } else {
            text = text.substring(0, selectionStart)
        }
        return [text, selectionStart, null]
    }),
)

/**
 * Behaves like readline's [backward_kill_line](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC15), i.e. deletes every character to the left of the caret until either the beginning of the text is found or a newline character ("\n") is reached.
 **/
export const backward_kill_line = wrap_input(
    needs_text((text, selectionStart) => {
        // If the caret is at the beginning of a line, join the lines
        if (selectionStart > 0 && text[selectionStart - 1] === "\n") {
            return [
                text.substring(0, selectionStart - 1) +
                    text.substring(selectionStart),
                selectionStart - 1,
                null,
            ]
        }
        let newLine
        // Find the closest newline
        for (
            newLine = selectionStart;
            newLine > 0 && text[newLine - 1] !== "\n";
            --newLine
        );
        // Remove everything between the newline and the caret
        return [
            text.substring(0, newLine) + text.substring(selectionStart),
            newLine,
            null,
        ]
    }),
)

/**
 * Behaves like readline's [kill_whole_line](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC15). Deletes every character between the two newlines the caret is in. If a newline can't be found on the left of the caret, everything is deleted until the beginning of the text is reached. If a newline can't be found on the right, everything is deleted until the end of the text is found.
 **/
export const kill_whole_line = wrap_input(
    needs_text((text, selectionStart) => {
        let firstNewLine
        let secondNewLine
        // Find the newline before the caret
        for (
            firstNewLine = selectionStart;
            firstNewLine > 0 && text[firstNewLine - 1] !== "\n";
            --firstNewLine
        );
        // Find the newline after the caret
        for (
            secondNewLine = selectionStart;
            secondNewLine < text.length && text[secondNewLine - 1] !== "\n";
            ++secondNewLine
        );
        // Remove everything between the newline and the caret
        return [
            text.substring(0, firstNewLine) + text.substring(secondNewLine),
            firstNewLine,
            null,
        ]
    }),
)

/**
 * Behaves like readline's [kill_word](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC15). Deletes every character from the caret to the end of a word, with words being defined by the wordpattern setting.
 **/
const kill_word_plain = wrap_input(
    needs_text((text, selectionStart) => {
        const boundaries = getWordBoundaries(text, selectionStart, false)
        if (selectionStart < boundaries[1]) {
            boundaries[0] = selectionStart
            // Remove everything between the newline and the caret
            return [
                text.substring(0, boundaries[0]) +
                    text.substring(boundaries[1]),
                boundaries[0],
                null,
            ]
        } else {
            return [null, selectionStart, null]
        }
    }),
)

export const kill_word = (e: HTMLElement) => {
    if (!e.isContentEditable) return kill_word_plain(e)

    const selection = e.ownerDocument.getSelection()
    const originalRange = selection.rangeCount
        ? selection.getRangeAt(0).cloneRange()
        : null
    let shouldDelete = false
    const selected = wrap_input(
        needs_text((text, start) => {
            const end = getWordBoundaries(text, start, false)[1]
            shouldDelete = end > start
            return [null, start, shouldDelete ? end : start]
        }),
    )(e)
    if (selected && shouldDelete && originalRange) {
        const end = selection.getRangeAt(0)
        selection.setBaseAndExtent(
            originalRange.startContainer,
            originalRange.startOffset,
            end.endContainer,
            end.endOffset,
        )
        e.ownerDocument.execCommand("insertText", false, "")
    }
    return selected
}

/**
 * Behaves like readline's [backward_kill_word](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC15). Deletes every character from the caret to the beginning of a word with word being defined by the wordpattern setting.
 **/
const backward_kill_word_plain = wrap_input(
    needs_text((text, selectionStart) => {
        const boundaries = getWordBoundaries(text, selectionStart, true)
        if (selectionStart > boundaries[0]) {
            boundaries[1] = selectionStart
            // Remove everything between the newline and the caret
            return [
                text.substring(0, boundaries[0]) +
                    text.substring(boundaries[1]),
                boundaries[0],
                null,
            ]
        } else {
            return [null, selectionStart, null]
        }
    }),
)

export const backward_kill_word = (e: HTMLElement) => {
    if (!e.isContentEditable) return backward_kill_word_plain(e)

    let shouldDelete = false
    const selected = wrap_input(
        needs_text((text, end) => {
            const lineStart = text.lastIndexOf("\n", end - 1) + 1
            const nextNewline = text.indexOf("\n", end)
            const lineEnd = nextNewline < 0 ? text.length : nextNewline
            if (!text.slice(lineStart, lineEnd).trim())
                return [null, null, null]
            const start = getWordBoundaries(text, end, true)[0]
            shouldDelete = start < end
            return [null, shouldDelete ? start : end, end]
        }),
    )(e)
    if (selected && shouldDelete)
        e.ownerDocument.execCommand("insertText", false, "")
    return selected
}

/** Deletes back to the previous sequence of letters, or deletes the selection. */
export const unix_word_rubout = wrap_input(
    needs_text((text, selectionStart, selectionEnd) => {
        if (selectionEnd === 0) return [null, selectionStart, null]
        let deletionStart =
            selectionStart === selectionEnd
                ? text
                      .substring(0, selectionStart)
                      .search(/[a-zA-Z]+[^a-zA-Z]*$/)
                : selectionStart
        if (deletionStart === -1) deletionStart = 0
        return [
            text.substring(0, deletionStart) + text.substring(selectionEnd),
            deletionStart,
            null,
        ]
    }),
)

/**
 * Behaves like readline's [beginning_of_line](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC12). Moves the caret to the right of the first newline character found at the left of the caret. If no newline can be found, move the caret to the beginning of the text.
 **/
export const beginning_of_line = wrap_input(
    needs_text((text, selectionStart) => {
        while (
            text[selectionStart - 1] !== undefined &&
            text[selectionStart - 1] !== "\n"
        )
            selectionStart -= 1
        return [null, selectionStart, null]
    }),
)

/**
 * Behaves like readline's [end_of_line](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC12). Moves the caret to the left of the first newline character found at the right of the caret. If no newline can be found, move the caret to the end of the text.
 **/
export const end_of_line = wrap_input(
    needs_text((text, selectionStart) => {
        while (
            text[selectionStart] !== undefined &&
            text[selectionStart] !== "\n"
        )
            selectionStart += 1
        return [null, selectionStart, null]
    }),
)

/**
 * Behaves like readline's [forward_char](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC12). Moves the caret one character to the right.
 **/
const forward_char_plain = wrap_input((text, selectionStart) => [
    null,
    selectionStart + 1,
    null,
])

/**
 * Behaves like readline's [backward_char](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC12). Moves the caret one character to the left.
 **/
const backward_char_plain = wrap_input(
    (text, selectionStart) => [null, selectionStart - 1, null],
)

function move_caret(
    e: HTMLElement,
    direction: "forward" | "backward",
    granularity: "character" | "line",
    plain: (e: HTMLElement) => boolean,
): boolean {
    if (!e?.isContentEditable) return plain(e)
    const selection = e.ownerDocument.getSelection()
    if (!selection?.anchorNode || !e.contains(selection.anchorNode)) return false
    const node = selection.anchorNode
    const offset = selection.anchorOffset
    selection.modify("move", direction, granularity)
    if (!selection.anchorNode || !e.contains(selection.anchorNode))
        selection.setBaseAndExtent(node, offset, node, offset)
    return true
}

export const forward_char = (e: HTMLElement) =>
    move_caret(e, "forward", "character", forward_char_plain)

export const backward_char = (e: HTMLElement) =>
    move_caret(e, "backward", "character", backward_char_plain)

const previous_line_plain = wrap_input(
    (text,selectionStart) => {
        const leftNewLinePos = text.slice(0, selectionStart).lastIndexOf("\n")
        let width = 0
        if (leftNewLinePos!==-1) {
            width = selectionStart - leftNewLinePos
        } else {
            return[null, selectionStart, null]
        }
        const previousLeftNewLinePos = text.slice(0, leftNewLinePos).lastIndexOf("\n", selectionStart)
        let position
        if (previousLeftNewLinePos + width < leftNewLinePos) {
            position = previousLeftNewLinePos + width
        } else {
            position=leftNewLinePos
        }
        return [null, position, null]
    }
)

const next_line_plain = wrap_input(
    (text, selectionStart) => {
        const leftNewLinePos = text.slice(0, selectionStart).lastIndexOf("\n")
        let width
        if (leftNewLinePos!==-1) {
            width = selectionStart - leftNewLinePos
        } else {
            width=selectionStart+1
        }
        const rightNewLinePos=text.indexOf("\n",selectionStart)
        let position
        if (rightNewLinePos==-1) {
            position=selectionStart
        } else {
            const nextRightNewLinePos = text.indexOf("\n", rightNewLinePos + 1)
            if (nextRightNewLinePos == -1 || rightNewLinePos + width < nextRightNewLinePos) {
                position = rightNewLinePos + width
            } else {
                position=nextRightNewLinePos
            }
        }
        return [null, position, null]
    }
)

export const previous_line = (e: HTMLElement) =>
    move_caret(e, "backward", "line", previous_line_plain)

export const next_line = (e: HTMLElement) =>
    move_caret(e, "forward", "line", next_line_plain)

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
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        const target = motionTarget(input.value, caret, motion)
        if (target === null || target === caret) return false
        input.setSelectionRange(target, target)
        return true
    })
}

/** Extend the active visual selection to a Vim motion target. */
export function visual_motion(e: HTMLElement, motion?: string): boolean {
    if (!e || !motion || !vimMotions.has(motion)) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return false
        const { anchorNode, anchorOffset } = selection
        const model = blockCaret(e)
        if (!model) return false
        const point = blockMotionTarget(e, model, motion)
        if (point === null ||
            (point.block === model.block && point.offset === model.textOffset))
            return false
        const [focusNode, focusOffset] = blockPointToDom(point.block, point.offset)
        if (!focusNode || !e.contains(focusNode)) return false
        // The anchor endpoint stays where it is; only the focus moves.
        selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const anchor = input.selectionDirection === "backward" ? input.selectionEnd : input.selectionStart
        const focus = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        const target = motionTarget(input.value, focus, motion)
        if (target === null || target === focus) return false
        input.setSelectionRange(Math.min(anchor, target), Math.max(anchor, target),
            target < anchor ? "backward" : "forward")
        return true
    })
}

export function delete_under_caret(e: HTMLElement): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        const model = blockCaret(e)
        if (!model) return false
        const [, lineEnd] = lineBounds(model.text, model.textOffset)
        if (model.textOffset >= lineEnd) return false
        selection.collapse(selection.focusNode, selection.focusOffset)
        selection.modify("extend", "forward", "character")
        if (selection.isCollapsed) return false
        if (isPlaceholderText(selection.focusNode as Text) &&
            selection.toString() === selection.focusNode.textContent) {
            selection.collapse(selection.anchorNode, selection.anchorOffset)
            return false
        }
        return e.ownerDocument.execCommand("insertText", false, "")
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        const [, lineEnd] = lineBounds(input.value, caret)
        if (caret >= lineEnd) return false
        input.setSelectionRange(caret, caret + 1)
        return input.ownerDocument.execCommand("insertText", false, "")
    })
}

export function delete_to_line_end(e: HTMLElement): boolean | Promise<boolean> {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        const model = blockCaret(e)
        if (!model) return false
        const [, lineEnd] = lineBounds(model.text, model.textOffset)
        if (model.textOffset >= lineEnd) return false
        const [node, offset] = blockPointToDom(model.block, lineEnd)
        if (!node || !e.contains(node)) return false
        selection.setBaseAndExtent(model.focusNode, model.focusOffset, node, offset)
        return deleteRichSelection(e,
            () => e.ownerDocument.execCommand("insertText", false, ""))
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        const [, lineEnd] = lineBounds(input.value, caret)
        if (caret >= lineEnd) return false
        input.setSelectionRange(caret, lineEnd)
        return input.ownerDocument.execCommand("insertText", false, "")
    })
}

export function delete_line(e: HTMLElement): boolean | Promise<boolean> {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        const block = caretBlock(e)
        if (!block) return false
        const unit = lineUnit(block)
        const previous = unit.previousElementSibling as HTMLElement | null
        const next = unit.nextElementSibling as HTMLElement | null
        const range = e.ownerDocument.createRange()
        if (previous) {
            // Text-level start: element-level endpoints make Firefox strip
            // neighboring whitespace. Element-level end only when the unit
            // ends with hard breaks or editor placeholders, so they are
            // removed with the unit instead of leaking into the previous one.
            const [startNode, startOffset] = blockBoundary(lastEditorBlock(previous), true)
            const [endNode, endOffset] = unitContentEnd(unit)
            range.setStart(startNode, startOffset)
            range.setEnd(endNode, endOffset)
        } else if (next) {
            const [startNode, startOffset] = blockBoundary(block, false)
            const [endNode, endOffset] = blockBoundary(firstEditorBlock(next), false)
            range.setStart(startNode, startOffset)
            range.setEnd(endNode, endOffset)
        } else {
            range.selectNodeContents(unit)
        }
        selection.removeAllRanges()
        selection.addRange(range)
        return deleteRichSelection(e, () => {
            if (!e.ownerDocument.execCommand("delete")) return false
            // A page that takes the Backspace places its own caret; place
            // one only after the native fallback.
            const remaining = editorBlocks(e)
            const following = next && next.isConnected
                ? remaining.find(candidate => candidate === next || next.contains(candidate)) || next
                : null
            const preceding = previous && previous.isConnected
                ? remaining.find(candidate => candidate === previous || previous.contains(candidate)) || previous
                : null
            if (following) {
                const [node, offset] = blockBoundary(following, false)
                selection.setBaseAndExtent(node, offset, node, offset)
            } else if (preceding) {
                const [node, offset] = blockBoundary(preceding, false)
                selection.setBaseAndExtent(node, offset, node, offset)
            } else {
                selection.setBaseAndExtent(e, 0, e, 0)
            }
            return true
        })
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLTextAreaElement) || input.selectionStart === null) return false
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        let start = input.value.lastIndexOf("\n", caret - 1) + 1
        const newline = input.value.indexOf("\n", caret)
        const end = newline < 0 ? input.value.length : newline + 1
        if (newline < 0 && start > 0) start -= 1
        input.setSelectionRange(start, end)
        return input.ownerDocument.execCommand("insertText", false, "")
    })
}

/** cc: empty the caret's line for replacement, keeping its block in place
 * so the replacement text stays in it. */
export function change_line(e: HTMLElement): boolean {
    if (!e) return false
    if (!e.isContentEditable) {
        return applyToElem(e, input => {
            if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
            if (input.selectionStart === null) return false
            const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
            const start = input.value.lastIndexOf("\n", caret - 1) + 1
            const newline = input.value.indexOf("\n", caret)
            const end = newline < 0 ? input.value.length : newline
            if (start === end) {
                input.setSelectionRange(start, start)
                return true
            }
            input.setSelectionRange(start, end)
            return input.ownerDocument.execCommand("insertText", false, "")
        })
    }
    const selection = e.ownerDocument.getSelection()
    const block = caretBlock(e)
    if (!block || !selection?.focusNode || !e.contains(selection.focusNode)) return false
    if (blockIsEmpty(block)) {
        // Nothing to empty: place the caret and let insert mode take over.
        const [node, offset] = blockBoundary(block, false)
        selection.setBaseAndExtent(node, offset, node, offset)
        return true
    }
    // The edit visual line change makes: selecting the whole block and
    // inserting nothing empties it through the page's own editor.
    selection.selectAllChildren(block)
    return e.ownerDocument.execCommand("insertText", false, "")
}

function visualMove(e: HTMLElement, direction: "forward" | "backward", unit: "character" | "line"): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !e.contains(selection.anchorNode)) return false
        const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
        selection.modify("extend", direction, unit)
        if (!selection.focusNode || !e.contains(selection.focusNode))
            selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        const { selectionStart: start, selectionEnd: end, selectionDirection } = input
        if (start === null || end === null) return false
        const anchor = selectionDirection === "backward" ? end : start
        const focus = selectionDirection === "backward" ? start : end
        const target = unit === "line"
            ? visualLinePosition(input.value, focus, direction)
            : Math.max(0, Math.min(input.value.length, focus + (direction === "forward" ? 1 : -1)))
        input.setSelectionRange(Math.min(anchor, target), Math.max(anchor, target), target < anchor ? "backward" : "forward")
        return true
    })
}

export const visual_forward_char = (e: HTMLElement) => visualMove(e, "forward", "character")
export const visual_backward_char = (e: HTMLElement) => visualMove(e, "backward", "character")
export const visual_next_line = (e: HTMLElement) => visualMove(e, "forward", "line")
export const visual_previous_line = (e: HTMLElement) => visualMove(e, "backward", "line")

/** Swap the active and fixed ends of an editor visual selection. */
export function visual_swap_ends(e: HTMLElement): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return false
        selection.setBaseAndExtent(
            selection.focusNode, selection.focusOffset,
            selection.anchorNode, selection.anchorOffset,
        )
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        input.setSelectionRange(input.selectionStart, input.selectionEnd,
            input.selectionDirection === "backward" ? "forward" : "backward")
        return true
    })
}

function visualTextObject(
    e: HTMLElement,
    find: (text: string, caret: number) => TextPair | null,
    around: boolean,
): boolean {
    if (e?.isContentEditable) {
        // Quote and paren pairs can span blocks: search the whole-editor
        // raw text, then map both endpoints back to their blocks.
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode ||
            !e.contains(selection.focusNode)) return false
        const model = blockCaret(e)
        if (!model) return false
        const global = editorTextModel(e, model)
        if (!global) return false
        const pair = find(global.text, global.caret)
        if (!pair) return false
        const bounds: TextPair = around ? [pair[0], pair[1] + 1] : [pair[0] + 1, pair[1]]
        const [startNode, startOffset] = globalPointToDom(global, bounds[0])
        const [endNode, endOffset] = globalPointToDom(global, bounds[1])
        if (!startNode || !endNode || !e.contains(startNode) || !e.contains(endNode))
            return false
        selection.setBaseAndExtent(startNode, startOffset, endNode, endOffset)
        return true
    }
    return visualTextRange(e, (text, caret) => {
        const pair = find(text, caret)
        return pair ? around ? [pair[0], pair[1] + 1] : [pair[0] + 1, pair[1]] : null
    })
}

function visualTextRange(
    e: HTMLElement,
    bounds: (text: string, caret: number, selected: boolean) => TextPair | null,
): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode ||
            !e.contains(selection.focusNode)) return false
        const selected = !selection.isCollapsed
        const model = blockCaret(e)
        if (!model) return false
        const selectionBounds = bounds(model.text, model.textOffset, selected)
        if (!selectionBounds) return false
        const [startNode, startOffset] = blockPointToDom(model.block, selectionBounds[0])
        const [endNode, endOffset] = blockPointToDom(model.block, selectionBounds[1])
        if (!startNode || !endNode || !e.contains(startNode) || !e.contains(endNode))
            return false
        selection.setBaseAndExtent(startNode, startOffset, endNode, endOffset)
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const selected = input.selectionStart !== input.selectionEnd
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        const selectionBounds = bounds(input.value, caret, selected)
        if (!selectionBounds) return false
        input.setSelectionRange(...selectionBounds, "forward")
        return true
    })
}

/** Select inside an enclosing ASCII or curly quote pair, or the next pair on this line. */
export const visual_inside_quotes = (e: HTMLElement) => visualTextObject(e, quotePair, false)
export const visual_around_quotes = (e: HTMLElement) => visualTextObject(e, quotePair, true)
export const visual_inside_parens = (e: HTMLElement) => visualTextObject(e, parenPair, false)
export const visual_around_parens = (e: HTMLElement) => visualTextObject(e, parenPair, true)

/** Single quotes: ASCII, with Jira-style curly ‘’ as their open and close. */
const singleQuotePair = (text: string, caret: number) => quotePair(text, caret, "'")

/** Backticks have no curly variants. */
const backtickPair = (text: string, caret: number) => quotePair(text, caret, "`")

/** Select inside an enclosing single-quoted string. */
export const visual_inside_single_quotes = (e: HTMLElement) => visualTextObject(e, singleQuotePair, false)
export const visual_around_single_quotes = (e: HTMLElement) => visualTextObject(e, singleQuotePair, true)

/** A code span as rich editors render `text`: a <code> or <tt> element,
 * or the <span class="code"> that Atlassian's ADF renders its code
 * mark as - the delimiters have become the element itself. */
function isCodeSpan(node: Node): node is HTMLElement {
    return node instanceof HTMLElement &&
        (node.nodeName === "CODE" || node.nodeName === "TT" ||
            (node.nodeName === "SPAN" && node.classList.contains("code")))
}

/** The elements immediately either side of the caret boundary, for a
 * selection the browser anchored on a parent element or in a text
 * node: the children around the offset, or the text node's siblings
 * at its edges. */
function caretBoundaryElements(node: Node, offset: number): HTMLElement[] {
    const candidates: Node[] = []
    if (node.nodeType === Node.ELEMENT_NODE) {
        const children = node.childNodes
        candidates.push(children[offset - 1], children[offset])
    } else {
        const length = node.nodeType === Node.TEXT_NODE
            ? node.textContent.length : 0
        if (offset === 0) candidates.push(node.previousSibling)
        if (offset === length) candidates.push(node.nextSibling)
    }
    return candidates.filter((candidate): candidate is HTMLElement =>
        candidate instanceof HTMLElement && isCodeSpan(candidate))
}

/** The code span around the caret, if any: Jira and other rich editors
 * turn `text` into a code-marked element, so the delimiters become the
 * element itself. The caret counts as on the span when it is inside
 * it or directly before or after it, however the browser anchors the
 * selection: on the parent element between children or in the text
 * node next to the span. */
function caretCodeSpan(e: HTMLElement): HTMLElement | null {
    const selection = e.ownerDocument.getSelection()
    if (!selection?.focusNode || !e.contains(selection.focusNode)) return null
    const block = caretBlock(e)
    if (!block) return null
    let node: Node = selection.focusNode
    while (node && node !== block) {
        if (isCodeSpan(node)) return node
        node = node.parentNode
    }
    if (selection.focusNode === block || block.contains(selection.focusNode)) {
        const spans = caretBoundaryElements(selection.focusNode, selection.focusOffset)
        if (spans.length) return spans[0]
    }
    return null
}

/** The first code span starting at or after the caret, on its line -
 * the same on-line fallback the literal pairs have. */
function codeSpanAfterCaret(e: HTMLElement): HTMLElement | null {
    const model = blockCaret(e)
    if (!model) return null
    const [, lineEnd] = lineBounds(model.text, model.textOffset)
    const segments = buildBlockText(model.block).segments
    for (const code of model.block.querySelectorAll("code, tt, span.code")) {
        if (!isCodeSpan(code) || !e.contains(code)) continue
        const start = segments.find(segment => !segment.isBr && code.contains(segment.node))
        if (!start) continue
        if (model.textOffset <= start.start && start.start < lineEnd) return code
    }
    return null
}

/** A code span as an i`/a` target: its contents, or the element itself,
 * which is what the delimiters have become. Text-level endpoints when
 * the span has text: editors such as ProseMirror map element-level ones
 * onto the span's outer boundaries and delete a neighbor's space. */
function selectCodeSpan(e: HTMLElement, span: HTMLElement, around: boolean): boolean {
    const selection = e.ownerDocument.getSelection()
    const range = e.ownerDocument.createRange()
    if (around) range.selectNode(span)
    else {
        const first = span.firstChild
        const last = span.lastChild
        if (first && first.nodeType === Node.TEXT_NODE &&
            last && last.nodeType === Node.TEXT_NODE) {
            range.setStart(first, 0)
            range.setEnd(last, last.textContent.length)
        } else range.selectNodeContents(span)
    }
    selection.removeAllRanges()
    selection.addRange(range)
    return true
}

/** i` and a`: a code span when the caret is on one; a literal backtick
 * pair otherwise, as in plain text and textareas. A caret elsewhere on
 * the line takes the first of the two the line offers: the literal
 * pair, or a code span further along. */
function visualBackticks(e: HTMLElement, around: boolean): boolean {
    if (e?.isContentEditable) {
        const span = caretCodeSpan(e)
        if (span) return selectCodeSpan(e, span, around)
        // A literal pair, if the line has one, wins over a code span
        // further along: visualTextObject leaves the selection alone
        // when it finds none.
        if (visualTextObject(e, backtickPair, around)) return true
        const after = codeSpanAfterCaret(e)
        if (after) return selectCodeSpan(e, after, around)
        return false
    }
    return visualTextObject(e, backtickPair, around)
}

/** Select inside an enclosing backtick-quoted string. */
export const visual_inside_backticks = (e: HTMLElement) => visualBackticks(e, false)
export const visual_around_backticks = (e: HTMLElement) => visualBackticks(e, true)

/** The block object: any of (), {} or [], nested by type - a
 * deliberate superset of Vim, whose ib/ab are aliases for i(/a( only
 * and whose braces are the separate iB/aB. */
export const visual_inside_brackets = (e: HTMLElement) => visualTextObject(e, bracketPair, false)
export const visual_around_brackets = (e: HTMLElement) => visualTextObject(e, bracketPair, true)

export const visual_inside_word = (e: HTMLElement) =>
    visualTextRange(e, (text, caret, selected) => wordTextBounds(text, caret, false, false, selected))
export const visual_around_word = (e: HTMLElement) =>
    visualTextRange(e, (text, caret, selected) => wordTextBounds(text, caret, true, false, selected))
export const visual_inside_big_word = (e: HTMLElement) =>
    visualTextRange(e, (text, caret, selected) => wordTextBounds(text, caret, false, true, selected))
export const visual_around_big_word = (e: HTMLElement) =>
    visualTextRange(e, (text, caret, selected) => wordTextBounds(text, caret, true, true, selected))

const lineSelections = new WeakMap<HTMLElement, { anchor: number; focus: number; reversed?: boolean }>()
function renderLineSelection(e: HTMLElement): boolean {
    const state = lineSelections.get(e)
    if (!state) return false
    const backward = state.focus < state.anchor ||
        (state.focus === state.anchor && state.reversed)
    if (e.isContentEditable) {
        const blocks = editorBlocks(e)
        const selection = e.ownerDocument.getSelection()
        const boundary = (block: HTMLElement, after: boolean): [Node, number] => {
            const parent = block.parentNode
            const index = Array.prototype.indexOf.call(parent.childNodes, block)
            return [parent, index + (after ? 1 : 0)]
        }
        const anchor = blocks[Math.min(state.anchor, blocks.length - 1)]
        const focus = blocks[Math.min(state.focus, blocks.length - 1)]
        selection.setBaseAndExtent(
            ...boundary(anchor, backward),
            ...boundary(focus, !backward),
        )
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        const starts = lineStarts(input.value)
        const anchor = Math.min(state.anchor, starts.length - 1)
        const focus = Math.min(state.focus, starts.length - 1)
        const first = Math.min(anchor, focus)
        const last = Math.max(anchor, focus)
        input.setSelectionRange(
            starts[first],
            starts[last + 1] ?? input.value.length,
            backward ? "backward" : "forward",
        )
        return true
    })
}

/** Begin selecting the whole logical line containing the caret. */
export function visual_line_start(e: HTMLElement): boolean {
    if (!e) return false
    let index = 0
    if (e.isContentEditable) {
        const block = caretBlock(e)
        if (!block) return false
        index = editorBlocks(e).indexOf(block)
    } else {
        index = applyToElem(e, input => {
            if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return -1
            return lineStarts(input.value).findIndex((start, i, starts) =>
                start <= input.selectionStart && (starts[i + 1] ?? Infinity) > input.selectionStart)
        })
        if (index < 0) return false
    }
    lineSelections.set(e, { anchor: index, focus: index })
    return renderLineSelection(e)
}

function visualLineMove(e: HTMLElement, delta: number): boolean {
    if (!e || !lineSelections.has(e)) return false
    const state = lineSelections.get(e)
    const count = e.isContentEditable ? editorBlocks(e).length :
        applyToElem(e, input => lineStarts(input.value).length)
    state.focus = Math.max(0, Math.min(count - 1, state.focus + delta))
    return renderLineSelection(e)
}

export const visual_line_next = (e: HTMLElement) => visualLineMove(e, 1)
export const visual_line_previous = (e: HTMLElement) => visualLineMove(e, -1)

/** Swap the active linewise endpoint without changing the selected lines. */
export function visual_line_swap_ends(e: HTMLElement): boolean {
    const state = e && lineSelections.get(e)
    if (!state) return false
    if (state.anchor === state.focus) state.reversed = !state.reversed
    else {
        const anchor = state.anchor
        state.anchor = state.focus
        state.focus = anchor
        state.reversed = false
    }
    return renderLineSelection(e)
}

/**
 * Behaves like readline's [forward_word](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC12). Moves the caret one word to the right, with words being defined by the wordpattern setting.
 **/
export const forward_word = wrap_input(
    needs_text((text, selectionStart) => {
        if (selectionStart === text.length) return [null, null, null]
        const boundaries = getWordBoundaries(text, selectionStart, false)
        return [null, boundaries[1], null]
    }),
)

/**
 * Behaves like readline's [backward_word](http://web.mit.edu/gnu/doc/html/rlman_1.html#SEC12). Moves the caret one word to the left, with words being defined by the wordpattern setting.
 **/
export const backward_word = wrap_input(
    (text, selectionStart) => {
        if (selectionStart === 0) return [null, null, null]
        const boundaries = getWordBoundaries(text, selectionStart, true)
        return [null, boundaries[0], null]
    },
)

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
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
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

function visualWord(e: HTMLElement, direction: "forward" | "backward"): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return false
        const { anchorNode, anchorOffset } = selection
        const model = blockCaret(e)
        if (!model) return false
        const point = blockWordStartTarget(e, model, direction)
        if (!point) return false
        const [focusNode, focusOffset] = blockPointToDom(point.block, point.offset)
        if (!focusNode || !e.contains(focusNode)) return false
        // The anchor endpoint stays where it is; only the focus moves.
        selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const anchor = input.selectionDirection === "backward" ? input.selectionEnd : input.selectionStart
        const focus = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        const target = vimWordTarget(input.value, focus, direction)
        input.setSelectionRange(Math.min(anchor, target), Math.max(anchor, target),
            target < anchor ? "backward" : "forward")
        return true
    })
}

export const visual_forward_word = (e: HTMLElement) => visualWord(e, "forward")
export const visual_backward_word = (e: HTMLElement) => visualWord(e, "backward")

/** Delete the current editor visual selection without rewriting surrounding markup. */
export function visual_delete(e: HTMLElement): boolean | Promise<boolean> {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode || selection.isCollapsed ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return false
        return deleteRichSelection(e,
            () => e.ownerDocument.execCommand("insertText", false, ""))
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionStart === input.selectionEnd) return false
        return input.ownerDocument.execCommand("insertText", false, "")
    })
}

/** Read the selected editor text for a clipboard yank, then collapse
 * to the yanked text's start: leaving visual mode deselects, as in Vim. */
export function visual_yank(e: HTMLElement): string | null {
    if (!e) return null
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode || selection.isCollapsed ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return null
        const text = selection.toString() || null
        const range = selection.getRangeAt(0)
        selection.setBaseAndExtent(
            range.startContainer, range.startOffset, range.startContainer, range.startOffset)
        return text
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return null
        if (input.selectionStart === null || input.selectionStart === input.selectionEnd) return null
        const text = input.value.slice(input.selectionStart, input.selectionEnd) || null
        input.setSelectionRange(input.selectionStart, input.selectionStart)
        return text
    })
}

/** Collapse a character selection to its own caret end, for leaving
 * visual mode without a selection. */
export function visual_deselect(e: HTMLElement): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        selection.collapse(selection.focusNode, selection.focusOffset)
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null) return false
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        input.setSelectionRange(caret, caret)
        return true
    })
}

/** Collapse a line selection into its focus line's start, for leaving
 * visual line mode: the block-range selection has no text-level caret of
 * its own. */
export function visual_line_deselect(e: HTMLElement): boolean {
    if (!e) return false
    const state = lineSelections.get(e)
    if (!state) return visual_deselect(e)
    if (e.isContentEditable) {
        const blocks = editorBlocks(e)
        const block = blocks[Math.min(state.focus, blocks.length - 1)]
        if (!block) return false
        const [node, offset] = blockBoundary(block, false)
        const selection = e.ownerDocument.getSelection()
        if (!selection || !node || !e.contains(node)) return false
        selection.setBaseAndExtent(node, offset, node, offset)
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        const starts = lineStarts(input.value)
        const start = starts[Math.min(state.focus, starts.length - 1)]
        if (start === undefined) return false
        input.setSelectionRange(start, start)
        return true
    })
}

/** Delete a characterwise selection before returning to insert mode,
 * with the caret where the changed text began, as in Vim. */
export function visual_change(e: HTMLElement): boolean | Promise<boolean> {
    if (!e) return false
    const point = e.isContentEditable ? rangeStartPoint(e) : null
    const deletion = visual_delete(e)
    if (point) keepChangeCaret(e, point, deletion)
    return deletion
}

/** The start of the selected range as a block-local point that survives
 * the deletion about to happen: everything before it is untouched, so
 * the same offset still names the change's start afterwards. */
function rangeStartPoint(e: HTMLElement): BlockPoint | null {
    const selection = e.ownerDocument.getSelection()
    if (!selection?.rangeCount) return null
    const range = selection.getRangeAt(0)
    const block = editorBlocks(e).find(
        candidate => candidate === range.startContainer ||
            candidate.contains(range.startContainer))
    if (!block) return null
    const model = buildBlockText(block, {
        node: range.startContainer,
        offset: range.startOffset,
    })
    if (model.caretTextOffset < 0) return null
    return { block, offset: model.caretTextOffset }
}

/** Vim puts the caret where the changed text began, whatever the page's
 * own delete handler did with it: Slack's editor removes the emptied
 * code span, merges its neighbors and lands the caret after them - the
 * end of the line for one span, just before the next span for two.
 * After the edit completes, put the caret back only when the page left
 * it elsewhere, so editors that place it correctly, such as
 * ProseMirror, never see an extra selection write. */
function keepChangeCaret(
    e: HTMLElement,
    point: BlockPoint,
    deletion: boolean | Promise<boolean>,
) {
    const restore = () => {
        // One more page turn: the page may re-render after deleting.
        setTimeout(() => {
            if (!e.isConnected || !e.contains(point.block)) return
            const caret = blockCaret(e)
            if (caret?.block === point.block && caret.textOffset === point.offset) return
            setBlockCaret(e, point)
        }, 0)
    }
    if (deletion && typeof (deletion as Promise<boolean>).then === "function")
        void (deletion as Promise<boolean>).then(restore, restore)
    else restore()
}

/** Keep the selected rich-text block in place so replacement text stays in it. */
export function visual_line_change(e: HTMLElement): boolean | Promise<boolean> {
    if (!e) return false
    if (!e.isContentEditable) return visual_delete(e)
    const state = lineSelections.get(e)
    if (!state || state.anchor !== state.focus) return false
    const block = editorBlocks(e)[state.anchor]
    const selection = e.ownerDocument.getSelection()
    if (!block || !selection?.anchorNode || !e.contains(selection.anchorNode)) return false
    selection.selectAllChildren(block)
    return e.ownerDocument.execCommand("insertText", false, "")
}

/** Copy complete selected editor lines, with a trailing newline for
 * linewise paste, then collapse to the first selected line's start:
 * leaving visual line mode deselects, as in Vim. */
export function visual_line_yank(e: HTMLElement): string | null {
    const state = e && lineSelections.get(e)
    if (!state) return null
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode) return null
        const blocks = editorBlocks(e)
        const lines: string[] = []
        for (let i = Math.min(state.anchor, state.focus); i <= Math.max(state.anchor, state.focus); i++) {
            selection.selectAllChildren(blocks[i])
            lines.push(selection.toString().replace(/\n$/, "") + "\n")
        }
        const first = blocks[Math.min(state.anchor, state.focus)]
        if (first) {
            const [node, offset] = blockBoundary(first, false)
            if (node && e.contains(node))
                selection.setBaseAndExtent(node, offset, node, offset)
        }
        return lines.join("")
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return null
        if (input.selectionStart === null || input.selectionStart === input.selectionEnd) return null
        const text = input.value.slice(input.selectionStart, input.selectionEnd).replace(/\n?$/, "\n")
        const starts = lineStarts(input.value)
        const start = starts[Math.min(state.anchor, state.focus)]
        if (start !== undefined) input.setSelectionRange(start, start)
        return text
    })
}

/** Replace whole line units with linewise register text: delete the
 * units page-first, then paste the register lines where they stood -
 * below the preceding unit, or above the following one. With neither
 * to anchor on - the only line, the whole editor selected, or a page
 * that re-rendered the surroundings - the first unit itself becomes
 * the register's first line and the rest each open a line below it,
 * so the register is never dropped after the deletion. */
async function putOverUnits(
    e: HTMLElement,
    text: string,
    firstUnit: HTMLElement,
    lastUnit: HTMLElement,
): Promise<boolean> {
    const previous = firstUnit.previousElementSibling as HTMLElement | null
    const next = lastUnit.nextElementSibling as HTMLElement | null
    if (previous || next) {
        const range = e.ownerDocument.createRange()
        if (previous) {
            // Text-level endpoints: element-level ones make Firefox strip
            // neighboring whitespace. Element end only after trailing hard
            // breaks and editor placeholders, so they go with the unit.
            const [startNode, startOffset] = blockBoundary(lastEditorBlock(previous), true)
            const [endNode, endOffset] = unitContentEnd(lastUnit)
            range.setStart(startNode, startOffset)
            range.setEnd(endNode, endOffset)
        } else {
            const [startNode, startOffset] = blockBoundary(firstEditorBlock(firstUnit), false)
            const [endNode, endOffset] = blockBoundary(firstEditorBlock(next), false)
            range.setStart(startNode, startOffset)
            range.setEnd(endNode, endOffset)
        }
        const selection = e.ownerDocument.getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        const deleted = await deleteRichSelection(e,
            () => e.ownerDocument.execCommand("delete"))
        if (!deleted) return false
        // The page may have re-rendered the surroundings: only trust units
        // that survived.
        if (previous?.isConnected) return putRichLinewise(e, text, false)
        if (next?.isConnected) return putRichLinewise(e, text, true)
    } else if (firstUnit !== lastUnit) {
        // No sibling either side: deleting straight across the units
        // would take the last block with them. Clear the units after
        // the first instead, so the first survives to be pasted into.
        const range = e.ownerDocument.createRange()
        const [startNode, startOffset] = blockBoundary(lastEditorBlock(firstUnit), true)
        const [endNode, endOffset] = unitContentEnd(lastUnit)
        range.setStart(startNode, startOffset)
        range.setEnd(endNode, endOffset)
        const selection = e.ownerDocument.getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        if (!await deleteRichSelection(e,
            () => e.ownerDocument.execCommand("delete"))) return false
    }
    // The register's lines go into the first unit: its content becomes
    // the first line, each further one a newly opened line below it. A
    // page that re-rendered even the first unit away still gets the
    // text at the caret the deletion left behind.
    const lines = text.replace(/\n$/, "").split("\n")
    if (firstUnit.isConnected) selectUnitContent(e, firstUnit)
    for (let i = 0; i < lines.length; i++) {
        if (i === 0) {
            if (lines[i]) {
                if (!e.ownerDocument.execCommand("insertText", false, lines[i]))
                    return false
            } else if (!e.ownerDocument.execCommand("delete")) return false
        } else {
            if (!await openLine(e, false)) return false
            if (lines[i] &&
                !e.ownerDocument.execCommand("insertText", false, lines[i]))
                return false
        }
    }
    return true
}

/** Select a unit's whole content, from its first block's start to its
 * last block's content end. */
function selectUnitContent(e: HTMLElement, unit: HTMLElement) {
    const selection = e.ownerDocument.getSelection()
    const [startNode, startOffset] = blockBoundary(firstEditorBlock(unit), false)
    const [endNode, endOffset] = unitContentEnd(unit)
    selection.setBaseAndExtent(startNode, startOffset, endNode, endOffset)
}

/** Visual p over a characterwise selection: a charwise register
 * replaces the selected characters; a linewise register replaces the
 * line units the selection touches. */
export function visual_put(
    e: HTMLElement,
    text?: string,
    linewise?: boolean,
): boolean | Promise<boolean> {
    if (!e || text === undefined) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode || selection.isCollapsed ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return false
        if (!linewise)
            return e.ownerDocument.execCommand("insertText", false, text)
        const blocks = editorBlocks(e)
        const containing = (node: Node) =>
            blocks.findIndex(block => block === node || block.contains(node))
        const first = containing(selection.anchorNode)
        const last = containing(selection.focusNode)
        if (first < 0 || last < 0) return false
        return putOverUnits(e, text,
            lineUnit(blocks[Math.min(first, last)]),
            lineUnit(blocks[Math.max(first, last)]))
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionStart === input.selectionEnd) return false
        if (!linewise) return input.ownerDocument.execCommand("insertText", false, text)
        // A linewise register replaces the lines the selection touches.
        const value = input.value
        const start = value.lastIndexOf("\n", input.selectionStart - 1) + 1
        const last = Math.max(input.selectionStart, input.selectionEnd - 1)
        const newline = value.indexOf("\n", last)
        input.setSelectionRange(start, newline < 0 ? value.length : newline)
        return input.ownerDocument.execCommand("insertText", false, text.replace(/\n$/, ""))
    })
}

/** Visual p over selected whole lines: a linewise register replaces the
 * selected units with its lines; a charwise register makes the first
 * unit its text and removes the remaining ones. */
export function visual_line_put(
    e: HTMLElement,
    text?: string,
    linewise?: boolean,
): boolean | Promise<boolean> {
    if (!e || text === undefined) return false
    const state = lineSelections.get(e)
    if (!state) return false
    const lo = Math.min(state.anchor, state.focus)
    const hi = Math.max(state.anchor, state.focus)
    if (e.isContentEditable) {
        const blocks = editorBlocks(e)
        if (lo >= blocks.length) return false
        const firstUnit = lineUnit(blocks[lo])
        const lastUnit = lineUnit(blocks[Math.min(hi, blocks.length - 1)])
        if (linewise) return putOverUnits(e, text, firstUnit, lastUnit)
        if (firstUnit === lastUnit) {
            selectUnitContent(e, firstUnit)
            return e.ownerDocument.execCommand("insertText", false, text)
        }
        return (async () => {
            // The units after the first go first, then the first unit's
            // content becomes the register text.
            const range = e.ownerDocument.createRange()
            const [startNode, startOffset] =
                blockBoundary(lastEditorBlock(firstUnit), true)
            const [endNode, endOffset] = unitContentEnd(lastUnit)
            range.setStart(startNode, startOffset)
            range.setEnd(endNode, endOffset)
            const selection = e.ownerDocument.getSelection()
            selection.removeAllRanges()
            selection.addRange(range)
            if (!await deleteRichSelection(e,
                () => e.ownerDocument.execCommand("delete"))) return false
            // A page that re-rendered the first unit away with the rest
            // still gets the register text at the caret the deletion
            // left behind.
            if (firstUnit.isConnected) selectUnitContent(e, firstUnit)
            return e.ownerDocument.execCommand("insertText", false, text)
        })()
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        const starts = lineStarts(input.value)
        if (lo >= starts.length) return false
        const start = starts[lo]
        const end = starts[hi + 1] ?? input.value.length
        input.setSelectionRange(start, end)
        return input.ownerDocument.execCommand("insertText", false,
            linewise ? text.replace(/\n$/, "") + "\n" : text + "\n")
    })
}

/** Copy the logical line containing the caret, including its newline. */
function yankWholeLine(e: HTMLElement): string | null {
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return null
        const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
        const block = caretBlock(e)
        if (!block) return null
        selection.selectAllChildren(block)
        const text = selection.toString().replace(/\n$/, "") + "\n"
        selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
        return text
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return null
        if (input.selectionStart === null) return null
        const start = input.value.lastIndexOf("\n", input.selectionStart - 1) + 1
        const newline = input.value.indexOf("\n", start)
        return input.value.slice(start, newline < 0 ? input.value.length : newline) + "\n"
    })
}

/** Copy from the caret to the logical line end, without its newline. */
export function yank_to_line_end(e: HTMLElement): string | null {
    if (!e) return null
    if (e.isContentEditable) {
        const model = blockCaret(e)
        if (!model) return null
        const [, lineEnd] = lineBounds(model.text, model.textOffset)
        return model.text.slice(model.textOffset, lineEnd) || null
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return null
        if (input.selectionStart === null) return null
        const newline = input.value.indexOf("\n", input.selectionStart)
        return input.value.slice(input.selectionStart, newline < 0 ? input.value.length : newline) || null
    })
}

const editorOperators = new WeakMap<HTMLElement, "d" | "c" | "y">()

/** The character command armed by f/t/F/T/r, completed by the
 * editorchar capture mode. */
let pendingCharKind: "f" | "t" | "F" | "T" | "r" | null = null

/** The last f/t/F/T per editor, for ; and ,. */
const lastFind = new WeakMap<HTMLElement, { char: string, kind: "f" | "t" | "F" | "T" }>()

function armChar(e: HTMLElement, kind: "f" | "t" | "F" | "T" | "r"): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
    } else if (!applyToElem(e, input =>
        input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) {
        return false
    }
    pendingCharKind = kind
    return true
}

/** Vim f: wait for the character to move to its next occurrence. */
export const vim_find = (e: HTMLElement) => armChar(e, "f")

/** Vim t: wait for the character to stop just before its occurrence. */
export const vim_till = (e: HTMLElement) => armChar(e, "t")

/** Vim F: like f, to the previous occurrence. */
export const vim_find_backward = (e: HTMLElement) => armChar(e, "F")

/** Vim T: like t, to the previous occurrence. */
export const vim_till_backward = (e: HTMLElement) => armChar(e, "T")

/** Vim r: wait for the character to replace the one under the caret. */
export const vim_replace = (e: HTMLElement) => armChar(e, "r")

/** The character captured by the editorchar mode, running the command
 * that armed it. The code point arrives as a string: the commandline
 * frame forwards editor functions as strings. */
export function vim_char_apply(e: HTMLElement, code?: string): boolean {
    const kind = pendingCharKind
    pendingCharKind = null
    if (!e || code === undefined || !kind) return false
    const char = String.fromCodePoint(Number(code))
    if (kind === "r") return replaceChar(e, char)
    const kind4 = kind
    const move = (text: string, caret: number, repeat: boolean) => {
        const target = vimFindTarget(text, caret, char, kind4, repeat)
        if (target === null) return null
        lastFind.set(e, { char, kind: kind4 })
        return target
    }
    if (e.isContentEditable) {
        const model = blockCaret(e)
        if (!model) return false
        const target = move(model.text, model.textOffset, false)
        if (target === null) return false
        return setBlockCaret(e, { block: model.block, offset: target })
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null) return false
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        const target = move(input.value, caret, false)
        if (target === null) return false
        input.setSelectionRange(target, target)
        return true
    })
}

/** Forget an armed character command: Escape or a non-character key. */
export function vim_char_cancel(_e?: HTMLElement): boolean {
    pendingCharKind = null
    return true
}

/** Vim ;: repeat the last f/t/F/T in its original direction, moving
 * past the occurrence a t/T already sits next to. */
export const vim_find_repeat = (e: HTMLElement) => findRepeat(e, false)

/** Vim ,: repeat the last find in the opposite direction, every time -
 * enough presses walk past the original starting point. */
export const vim_find_repeat_reverse = (e: HTMLElement) => findRepeat(e, true)

/** The last editor search per editor, for n and N. */
const lastSearch = new WeakMap<HTMLElement, { query: string, backward: boolean }>()

/** Select the next occurrence of a query, wrapping around like Vim's
 * wrapscan: forward from just past the caret, or backward from the
 * last match that ends at or before it, so the match the caret is
 * inside or starts on is skipped. The match is selected so it is
 * visible, and the next search starts at its edge, so n does not find
 * it again. The last search is left alone: only the prompting commands
 * remember a new one, so n always repeats the original direction and N
 * always the opposite. */
function searchEditor(e: HTMLElement, query: string, backward: boolean): boolean {
    if (!e || !query) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return false
        const blocks = editorBlocks(e)
        const blockStarts: number[] = []
        let text = ""
        for (const block of blocks) {
            blockStarts.push(text.length)
            text += buildBlockText(block).text + "\n"
        }
        const offsetOf = (node: Node, offset: number): number | null => {
            const index = blocks.findIndex(block =>
                node === block || block.contains(node))
            if (index < 0) return null
            const model = buildBlockText(blocks[index], { node, offset })
            return model.caretTextOffset < 0
                ? null : blockStarts[index] + model.caretTextOffset
        }
        const focus = offsetOf(selection.focusNode, selection.focusOffset)
        if (focus === null) return false
        const anchor = selection.isCollapsed ? focus
            : offsetOf(selection.anchorNode, selection.anchorOffset)
        if (anchor === null) return false
        // Forward skips the match the caret is inside, as Vim does;
        // backward excludes the match whose start the caret is on.
        const from = backward
            ? Math.min(anchor, focus)
            : Math.max(anchor, focus) + (selection.isCollapsed ? 1 : 0)
        const index = searchWrapIndex(text, query, from, backward)
        if (index === null) return false
        const global = { blocks, blockStarts }
        const [anchorNode, anchorOffset] = globalPointToDom(global, index)
        const [focusNode, focusOffset] = globalPointToDom(global, index + query.length)
        if (!anchorNode || !focusNode || !e.contains(anchorNode) || !e.contains(focusNode))
            return false
        selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const value = input.value
        const collapsed = input.selectionStart === input.selectionEnd
        const from = backward ? input.selectionStart
            : collapsed ? input.selectionEnd + 1 : input.selectionEnd
        const index = searchWrapIndex(value, query, from, backward)
        if (index === null) return false
        input.setSelectionRange(index, index + query.length)
        return true
    })
}

/** A search from a prompt or a word search: remember it on success, so
 * n repeats its direction and N the opposite one. */
function searchAndRemember(e: HTMLElement, query: string, backward: boolean): boolean {
    const found = searchEditor(e, query, backward)
    if (found) lastSearch.set(e, { query, backward })
    return found
}

/** The word under the caret, as Vim's * and # search it. */
function wordUnderCaret(e: HTMLElement): string | null {
    if (e.isContentEditable) {
        const model = blockCaret(e)
        if (!model) return null
        const bounds = wordTextBounds(model.text, model.textOffset, false)
        return bounds ? model.text.slice(bounds[0], bounds[1]) : null
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return null
        if (input.selectionStart === null) return null
        const bounds = wordTextBounds(input.value, input.selectionStart, false)
        return bounds ? input.value.slice(bounds[0], bounds[1]) : null
    })
}

/** / : search forward for the words typed after the command, matched
 * literally rather than as a pattern. An empty query repeats the last
 * search, as Vim does. */
export function editor_search(e: HTMLElement, ...query: string[]): boolean {
    return searchFromPrompt(e, query.join(" "), false)
}

/** ? : search backward, the query likewise matched literally. */
export function editor_search_backward(e: HTMLElement, ...query: string[]): boolean {
    return searchFromPrompt(e, query.join(" "), true)
}

function searchFromPrompt(e: HTMLElement, query: string, backward: boolean): boolean {
    if (!e) return false
    if (!query) {
        const last = lastSearch.get(e)
        return last ? searchEditor(e, last.query, backward) : false
    }
    return searchAndRemember(e, query, backward)
}

/** n : repeat the last search in the direction it was prompted with.
 * The remembered direction is never rewritten, so n after N goes
 * forward again. */
export function editor_search_next(e: HTMLElement): boolean {
    if (!e) return false
    const last = lastSearch.get(e)
    return last ? searchEditor(e, last.query, last.backward) : false
}

/** N : repeat the last search in the opposite direction, every time. */
export function editor_search_previous(e: HTMLElement): boolean {
    if (!e) return false
    const last = lastSearch.get(e)
    return last ? searchEditor(e, last.query, !last.backward) : false
}

/** * : search forward for the word under the caret. The word is
 * matched as a literal substring, not with Vim's word boundaries, so
 * a search for "foo" also lands inside "foobar". */
export const editor_search_word_forward = (e: HTMLElement) => {
    if (!e) return false
    const query = wordUnderCaret(e)
    return query === null ? false : searchAndRemember(e, query, false)
}

/** # : search backward for the word under the caret, likewise as a
 * literal substring rather than with Vim's word boundaries. */
export const editor_search_word_backward = (e: HTMLElement) => {
    if (!e) return false
    const query = wordUnderCaret(e)
    return query === null ? false : searchAndRemember(e, query, true)
}

/** >> and << (and visual > and <): change the nesting of the list item
 * under the caret by giving the page its own Tab or Shift-Tab, as Jira's
 * editor does interactively. Outside lists, or for pages that ignore
 * the key, decline: inserting tab characters into rich text would be
 * wrong. */
function dispatchListKey(e: HTMLElement, shift: boolean): boolean {
    const selection = e.ownerDocument.getSelection()
    if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
    const block = caretBlock(e)
    if (!block) return false
    const item = block.closest("li")
    if (!(item instanceof HTMLElement) || item === e || !e.contains(item)) return false
    const html = e.innerHTML
    const consumed = dispatchSyntheticKey(e, "Tab", shift)
    return consumed || e.innerHTML !== html
}

/** >> : nest the list item under the caret one level deeper. */
export const editor_indent = (e: HTMLElement) =>
    !e || !e.isContentEditable ? false : dispatchListKey(e, false)

/** << : lift the list item under the caret one level out. */
export const editor_outdent = (e: HTMLElement) =>
    !e || !e.isContentEditable ? false : dispatchListKey(e, true)

/** Visual > and < on one line: collapse to a single line - the
 * caret's for a character selection, the topmost for a line selection
 * - so the page's Tab cannot renest a whole selection, then indent or
 * outdent it. */
function visualIndent(
    e: HTMLElement,
    block: HTMLElement | null,
    shift: boolean,
): boolean | Promise<boolean> {
    if (!e || !e.isContentEditable || !block) return false
    const selection = e.ownerDocument.getSelection()
    if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
    const [node, offset] = blockBoundary(block, false)
    selection.setBaseAndExtent(node, offset, node, offset)
    return (async () => {
        // Let the page read the collapsed caret before the key arrives.
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        return dispatchListKey(e, shift)
    })()
}

/** Visual > : indent the line the caret is on. */
export const visual_indent = (e: HTMLElement) =>
    visualIndent(e, e ? caretBlock(e) : null, false)

/** Visual < : outdent the line the caret is on. */
export const visual_outdent = (e: HTMLElement) =>
    visualIndent(e, e ? caretBlock(e) : null, true)

/** Visual line > : indent the topmost selected line. */
export const visual_line_indent = (e: HTMLElement) => visualLineIndent(e, false)

/** Visual line < : outdent the topmost selected line. */
export const visual_line_outdent = (e: HTMLElement) => visualLineIndent(e, true)

function visualLineIndent(e: HTMLElement, shift: boolean): boolean | Promise<boolean> {
    if (!e) return false
    const state = lineSelections.get(e)
    if (!state) return false
    const blocks = e.isContentEditable ? editorBlocks(e) : []
    // The topmost selected line, whichever end the selection started
    // from: the page's Tab goes to one line only.
    const first = Math.min(state.anchor, state.focus, blocks.length - 1)
    return visualIndent(e, blocks[first] || null, shift)
}

function findRepeat(e: HTMLElement, reverse: boolean): boolean {
    if (!e) return false
    const find = lastFind.get(e)
    if (!find) return false
    const flip: Record<"f" | "t" | "F" | "T", "f" | "t" | "F" | "T"> = {
        f: "F", t: "T", F: "f", T: "t",
    }
    // ; always repeats the original direction and , always the opposite
    // one; the stored find is never rewritten, so , keeps walking past
    // the original starting point instead of toggling back.
    const kind = reverse ? flip[find.kind] : find.kind
    if (e.isContentEditable) {
        const model = blockCaret(e)
        if (!model) return false
        const target = vimFindTarget(model.text, model.textOffset, find.char, kind, true)
        if (target === null) return false
        return setBlockCaret(e, { block: model.block, offset: target })
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null) return false
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        const target = vimFindTarget(input.value, caret, find.char, kind, true)
        if (target === null) return false
        input.setSelectionRange(target, target)
        return true
    })
}

/** Vim r: replace the character under the caret, keeping surrounding
 * formatting. Line breaks are not replaceable: that would join lines. */
function replaceChar(e: HTMLElement, char: string): boolean {
    if (e.isContentEditable) {
        const model = blockCaret(e)
        if (!model) return false
        const at = model.textOffset
        if (at >= model.text.length || model.text[at] === "\n") return false
        const start = blockPointToDom(model.block, at)
        const end = blockPointToDom(model.block, at + 1)
        if (!start[0] || !end[0]) return false
        const selection = e.ownerDocument.getSelection()
        selection.setBaseAndExtent(start[0], start[1], end[0], end[1])
        return e.ownerDocument.execCommand("insertText", false, char)
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null) return false
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        if (caret >= input.value.length || input.value[caret] === "\n") return false
        input.setSelectionRange(caret, caret + 1)
        return input.ownerDocument.execCommand("insertText", false, char)
    })
}

/** Begin an opt-in editor operator, completed by a motion or text object. */
export function operator_start(e: HTMLElement, operator?: string): boolean {
    if (!e || (operator !== "d" && operator !== "c" && operator !== "y")) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !e.contains(selection.anchorNode) || !selection.isCollapsed)
            return false
    } else if (!applyToElem(e, input =>
        (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) &&
        input.selectionStart !== null && input.selectionStart === input.selectionEnd)) {
        return false
    }
    editorOperators.set(e, operator)
    return true
}

/** Cancel a pending operator without editing the field. */
export function operator_cancel(e: HTMLElement): boolean {
    if (e) editorOperators.delete(e)
    return true
}

function selectChangeWord(e: HTMLElement): boolean {
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        const model = blockCaret(e)
        if (!model) return false
        const end = changeWordTarget(model.text, model.textOffset)
        if (end === model.textOffset) return false
        const [node, offset] = blockPointToDom(model.block, end)
        if (!node || !e.contains(node)) return false
        selection.setBaseAndExtent(model.focusNode, model.focusOffset, node, offset)
        return true
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null) return false
        const start = input.selectionStart
        const end = changeWordTarget(input.value, start)
        if (end === start) return false
        input.setSelectionRange(start, end)
        return true
    })
}

interface YankResult {
    operator: "y"
    text: string
    linewise: boolean
}

/** Motion and text-object selectors for the operator dispatcher. */
const operatorMotions: Record<string, (e: HTMLElement) => boolean> = {
    w: e => visualWord(e, "forward"),
    b: e => visualWord(e, "backward"),
    inside_parens: e => visualTextObject(e, parenPair, false),
    around_parens: e => visualTextObject(e, parenPair, true),
    inside_quotes: e => visualTextObject(e, quotePair, false),
    around_quotes: e => visualTextObject(e, quotePair, true),
    inside_single_quotes: e => visualTextObject(e, singleQuotePair, false),
    around_single_quotes: e => visualTextObject(e, singleQuotePair, true),
    inside_backticks: e => visualBackticks(e, false),
    around_backticks: e => visualBackticks(e, true),
    inside_brackets: visual_inside_brackets,
    around_brackets: visual_around_brackets,
    inside_word: visual_inside_word,
    around_word: visual_around_word,
    inside_big_word: visual_inside_big_word,
    around_big_word: visual_around_big_word,
}

/** Apply the pending operator to a Vim motion or text object. */
export function operator_apply(e: HTMLElement, motion?: string): "d" | "c" | YankResult | null {
    const operator = e && editorOperators.get(e)
    if (!operator) return null
    if (motion === "line") {
        if (operator === "y") {
            const text = yankWholeLine(e)
            if (text === null) {
                // The yank failed: consume the pending operator, as Vim
                // cancels an operator whose motion fails.
                editorOperators.delete(e)
                return null
            }
            editorOperators.delete(e)
            return { operator: "y", text, linewise: true }
        }
        if (operator === "d") {
            editorOperators.delete(e)
            return delete_line(e) ? "d" : null
        }
        if (operator === "c") {
            editorOperators.delete(e)
            // cc empties the line for replacement; the proxy switches to
            // insert mode on the "c" result once the edit is done.
            return change_line(e) ? "c" : null
        }
        editorOperators.delete(e)
        return null
    }
    const selection = e.isContentEditable ? e.ownerDocument.getSelection() : null
    const originalNode = selection?.anchorNode
    const originalOffset = selection?.anchorOffset
    const originalPosition = selection ? null : applyToElem(e, input => input.selectionStart)
    // cw keeps trailing whitespace out of the selection, unlike dw.
    const selected = operator === "c" && motion === "w"
        ? selectChangeWord(e)
        : motion ? operatorMotions[motion]?.(e) ??
            (vimMotions.has(motion) ? visual_motion(e, motion) : false)
        : false
    if (!selected) {
        editorOperators.delete(e)
        return null
    }
    if (operator === "y") {
        const text = visual_yank(e)
        if (selection && originalNode)
            selection.setBaseAndExtent(originalNode, originalOffset, originalNode, originalOffset)
        else if (originalPosition !== null)
            applyToElem(e, input => input.setSelectionRange(originalPosition, originalPosition))
        if (text === null) {
            editorOperators.delete(e)
            return null
        }
        editorOperators.delete(e)
        return { operator: "y", text, linewise: false }
    }
    const changePoint = operator === "c" && selection ? rangeStartPoint(e) : null
    const deletion = visual_delete(e)
    if (!deletion) {
        editorOperators.delete(e)
        return null
    }
    if (changePoint) keepChangeCaret(e, changePoint, deletion)
    editorOperators.delete(e)
    return operator
}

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

function openLine(e: HTMLElement, before: boolean): boolean | Promise<boolean> {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        const original = [
            selection.anchorNode,
            selection.anchorOffset,
            selection.focusNode,
            selection.focusOffset,
        ] as const
        const block = caretBlock(e)
        if (!block) return false
        const previous = before ? previousLineBlock(e, block) : null
        return (async () => {
            // Pages such as Jira keep their own editor caret and update it from
            // selectionchange events, not directly from the DOM selection.
            // Move inside text, yield one page turn, then give them the key.
            // For O/P with a line above, enter at the end of that line: the
            // page's caret then lands in the new line by itself.
            const target = previous || block
            const [boundaryNode, boundaryOffset] =
                blockBoundary(target, previous ? true : !before)
            selection.setBaseAndExtent(boundaryNode, boundaryOffset, boundaryNode, boundaryOffset)
            await new Promise<void>(resolve => setTimeout(resolve, 0))
            if (!selection.focusNode || !e.contains(selection.focusNode)) {
                selection.setBaseAndExtent(...original)
                return false
            }
            const oldBlock = block.previousElementSibling
            const oldUnit = lineUnit(block).previousElementSibling
            const html = e.innerHTML
            const cancelled = dispatchSyntheticKey(e, "Enter")
            if (!cancelled) await new Promise<void>(resolve => setTimeout(resolve, 0))
            if (cancelled || e.innerHTML !== html) {
                if (before && !previous) {
                    // No line above to split: the page split at the caret
                    // instead, pushing the text down into a new block and
                    // leaving the caret with it, as ProseMirror does. The
                    // opened line is the empty block or unit directly above
                    // the caret's: move into it. Dispatching ArrowUp moved
                    // nothing, because no editor acts on an arrow key that
                    // the browser itself did not move the caret for.
                    await new Promise<void>(resolve => setTimeout(resolve, 0))
                    const focus = caretBlock(e)
                    const settled = focus ? blockIsEmpty(focus) : false
                    let opened: HTMLElement | null = null
                    if (!settled && focus) {
                        for (const candidate of [
                            focus.previousElementSibling,
                            lineUnit(focus).previousElementSibling,
                        ]) {
                            if (candidate instanceof HTMLElement &&
                                candidate !== oldBlock && candidate !== oldUnit &&
                                unitIsEmpty(candidate)) {
                                opened = candidate
                                break
                            }
                        }
                    }
                    if (!settled && !opened) {
                        // The page's split has a shape we do not recognize.
                        // Restore the selection and decline rather than
                        // paste into the middle of a line. Any line the page
                        // opened is its own Enter result.
                        selection.setBaseAndExtent(...original)
                        return false
                    }
                    if (opened) {
                        const [node, offset] =
                            blockBoundary(firstEditorBlock(opened), false)
                        selection.setBaseAndExtent(node, offset, node, offset)
                        // Let the page read the new selection before a
                        // caller inserts the pasted text.
                        await new Promise<void>(resolve => setTimeout(resolve, 0))
                    }
                }
                return true
            }
            // Splitting a nested block would flatten lists or tables. Leave
            // those to editor-aware pages and decline here if ignored.
            if (block.parentNode !== e) {
                selection.setBaseAndExtent(...original)
                return false
            }
            const oldNext = block.nextElementSibling
            const blockCount = e.children.length
            const offset = before ? 0 : block.childNodes.length
            selection.setBaseAndExtent(block, offset, block, offset)
            if (!e.ownerDocument.execCommand("insertParagraph")) return false
            const inserted = before ? block : block.nextElementSibling
            if (!inserted || inserted.parentNode !== e ||
                e.children.length !== blockCount + 1 || block.nextElementSibling === oldNext) {
                e.ownerDocument.execCommand("undo")
                return false
            }
            selection.setBaseAndExtent(inserted, 0, inserted, 0)
            return true
        })()
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLTextAreaElement) || input.selectionStart === null) return false
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        const lineStart = input.value.lastIndexOf("\n", caret - 1) + 1
        const newline = input.value.indexOf("\n", caret)
        const position = before ? lineStart : newline < 0 ? input.value.length : newline
        input.setSelectionRange(position, position)
        if (!input.ownerDocument.execCommand("insertText", false, "\n")) return false
        input.setSelectionRange(position + (before ? 0 : 1), position + (before ? 0 : 1))
        return true
    })
}

/** Open a new logical line below the current line and enter insert mode. */
export const open_below = (e: HTMLElement) => openLine(e, false)

/** Open a new logical line above the current line and enter insert mode. */
export const open_above = (e: HTMLElement) => openLine(e, true)

async function putRichLinewise(e: HTMLElement, text: string, before: boolean): Promise<boolean> {
    const lines = text.replace(/\n$/, "").split("\n")
    if (!await openLine(e, before)) return false
    for (let i = 0; i < lines.length; i++) {
        if (i > 0 && !await openLine(e, false)) return false
        if (lines[i] &&
            !e.ownerDocument.execCommand("insertText", false, lines[i])) return false
    }
    return true
}

function put(e: HTMLElement, text?: string, linewise = false, before = false): boolean | Promise<boolean> {
    if (!e || text === undefined) return false
    if (e.isContentEditable) {
        if (linewise) return putRichLinewise(e, text, before)
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        selection.collapse(selection.focusNode, selection.focusOffset)
        if (!before) {
            const node = selection.anchorNode
            const offset = selection.anchorOffset
            selection.modify("move", "forward", "character")
            if (!selection.anchorNode || !e.contains(selection.anchorNode))
                selection.setBaseAndExtent(node, offset, node, offset)
        }
        return e.ownerDocument.execCommand("insertText", false, text)
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const caret = input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd
        let position = caret
        let insertion = text
        if (linewise) {
            const lineStart = input.value.lastIndexOf("\n", caret - 1) + 1
            const newline = input.value.indexOf("\n", caret)
            position = before ? lineStart : newline < 0 ? input.value.length : newline + 1
            if (!before && newline < 0) insertion = "\n" + text.replace(/\n$/, "")
        } else if (!before) {
            const newline = input.value.indexOf("\n", caret)
            position = Math.min(caret + 1, newline < 0 ? input.value.length : newline)
        }
        input.setSelectionRange(position, position)
        return input.ownerDocument.execCommand("insertText", false, insertion)
    })
}

/** Paste the unnamed register after the caret or below its line. */
export const put_after = (e: HTMLElement, text?: string, linewise?: boolean) =>
    put(e, text, linewise, false)

/** Paste the unnamed register before the caret or above its line. */
export const put_before = (e: HTMLElement, text?: string, linewise?: boolean) =>
    put(e, text, linewise, true)

/**
 * Insert text in the current input.
 **/
export const insert_text = wrap_input(
    (text, selectionStart, selectionEnd, arg) => [
        text.slice(0, selectionStart) + arg + text.slice(selectionEnd),
        selectionStart + arg.length,
        null,
    ],
)

export const rot13 = wrap_input((text, selectionStart, selectionEnd) => [
    rot13_helper(text.slice(0, selectionStart) + text.slice(selectionEnd)),
    selectionStart,
    null,
])

export const jumble = wrap_input((text, selectionStart, selectionEnd) => [
    jumble_helper(text.slice(0, selectionStart) + text.slice(selectionEnd)),
    selectionStart,
    null,
])
