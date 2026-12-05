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
    inputCaret,
    wrap_input,
    needs_text,
    getWordBoundaries,
    wordAfterPos,
    rot13_helper,
    jumble_helper
} from "@src/lib/editor_utils"
import {
    changeWordTarget,
    lineBounds,
    lineStarts,
    motionTarget,
    parenPair,
    quotePair,
    vimFindTarget,
    vimMotions,
    vimWordTarget,
} from "@src/lib/editor_text"
import {
    blockBoundary,
    blockCaret,
    blockIsEmpty,
    blockMotionTarget,
    blockPointToDom,
    blockWordStartTarget,
    caretBlock,
    deleteRichSelection,
    dispatchSyntheticKey,
    editorBlocks,
    firstEditorBlock,
    isPlaceholderText,
    lastEditorBlock,
    lineUnit,
    previousLineBlock,
    setBlockCaret,
    unitContentEnd,
    unitIsEmpty,
} from "@src/lib/editor_dom"

export {
    editor_search,
    editor_search_backward,
    editor_search_next,
    editor_search_previous,
    editor_search_word_forward,
    editor_search_word_backward,
} from "@src/lib/editor_search"

import {
    keepChangeCaret,
    lineSelectionBounds,
    lineSelections,
    rangeStartPoint,
    visualBackticks,
    visual_delete,
    visual_inside_big_word,
    visual_inside_brackets,
    visual_inside_word,
    visual_around_big_word,
    visual_around_brackets,
    visual_around_word,
    visual_motion,
    visualTextObject,
    singleQuotePair,
    visualWord,
    visual_yank,
} from "@src/lib/editor_visual"

export {
    visual_motion,
    visual_forward_char,
    visual_backward_char,
    visual_next_line,
    visual_previous_line,
    visual_swap_ends,
    visual_inside_quotes,
    visual_around_quotes,
    visual_inside_parens,
    visual_around_parens,
    visual_inside_single_quotes,
    visual_around_single_quotes,
    visual_inside_backticks,
    visual_around_backticks,
    visual_inside_brackets,
    visual_around_brackets,
    visual_inside_word,
    visual_around_word,
    visual_inside_big_word,
    visual_around_big_word,
    visual_line_start,
    visual_line_next,
    visual_line_previous,
    visual_line_swap_ends,
    visual_forward_word,
    visual_backward_word,
    visual_delete,
    visual_yank,
    visual_deselect,
    visual_line_deselect,
    visual_change,
    visual_line_change,
    visual_line_yank,
} from "@src/lib/editor_visual"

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
        const caret = inputCaret(input)
        const target = motionTarget(input.value, caret, motion)
        if (target === null || target === caret) return false
        input.setSelectionRange(target, target)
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
        const point = { block: model.block, offset: model.textOffset }
        const deletion = e.ownerDocument.execCommand("insertText", false, "")
        keepChangeCaret(e, point, deletion)
        return deletion
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const caret = inputCaret(input)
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
        const point = { block: model.block, offset: model.textOffset }
        const deletion = deleteRichSelection(e,
            () => e.ownerDocument.execCommand("insertText", false, ""))
        keepChangeCaret(e, point, deletion)
        return deletion
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionEnd === null) return false
        const caret = inputCaret(input)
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
        const caret = inputCaret(input)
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
            const caret = inputCaret(input)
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
    if (e.isContentEditable) {
        const blocks = editorBlocks(e)
        if (Math.min(state.anchor, state.focus) >= blocks.length) return false
        const bounds = lineSelectionBounds(state, blocks.length)
        const firstUnit = lineUnit(blocks[bounds.first])
        const lastUnit = lineUnit(blocks[bounds.last])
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
        if (Math.min(state.anchor, state.focus) >= starts.length) return false
        const bounds = lineSelectionBounds(state, starts.length)
        const start = starts[bounds.first]
        const end = starts[bounds.last + 1] ?? input.value.length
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

/** The range an operator applies to for an f/t/F/T target. Vim's f/F
 * include the found character, t/T stop before it; in this insertion
 * point model that means the target's neighbouring offset on the far
 * side. A target equal to the caret is a zero-width motion, which Vim
 * aborts. */
function findOperatorRange(
    caret: number,
    target: number,
    kind: "f" | "t" | "F" | "T",
): [number, number] | null {
    if (target === caret) return null
    return kind === "f" || kind === "t"
        ? [caret, target + 1]
        : [target, caret + 1]
}

/** Apply the character captured by the editorchar mode, running the
 * command that armed it. The code point arrives as a string: the
 * commandline frame forwards editor functions as strings. When an
 * operator is pending (dfx, ctx), the captured character is its
 * motion instead of a plain move. */
export function vim_char_apply(
    e: HTMLElement,
    code?: string,
): boolean | "d" | "c" | YankResult | null {
    const kind = pendingCharKind
    pendingCharKind = null
    if (!e || code === undefined || !kind) return false
    const char = String.fromCodePoint(Number(code))
    if (kind === "r") return replaceChar(e, char)
    const kind4 = kind
    const operator = editorOperators.get(e) || null
    const move = (text: string, caret: number, repeat: boolean) => {
        const target = vimFindTarget(text, caret, char, kind4, repeat)
        if (target === null) return null
        lastFind.set(e, { char, kind: kind4 })
        return target
    }
    const abort = () => {
        editorOperators.delete(e)
        return false
    }
    if (e.isContentEditable) {
        const model = blockCaret(e)
        if (!model) return abort()
        const target = move(model.text, model.textOffset, false)
        if (target === null) return abort()
        if (!operator) return setBlockCaret(e, { block: model.block, offset: target })
        const range = findOperatorRange(model.textOffset, target, kind4)
        if (!range) return abort()
        const [startNode, startOffset] = blockPointToDom(model.block, range[0])
        const [endNode, endOffset] = blockPointToDom(model.block, range[1])
        if (!startNode || !endNode || !e.contains(startNode) || !e.contains(endNode))
            return abort()
        const selection = e.ownerDocument.getSelection()
        selection.setBaseAndExtent(startNode, startOffset, endNode, endOffset)
        return applyOperatorSelection(e, operator, () =>
            setBlockCaret(e, { block: model.block, offset: model.textOffset }))
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null) return false
        const caret = inputCaret(input)
        const target = move(input.value, caret, false)
        if (target === null) return abort()
        if (!operator) {
            input.setSelectionRange(target, target)
            return true
        }
        const range = findOperatorRange(caret, target, kind4)
        if (!range) return abort()
        input.setSelectionRange(range[0], range[1])
        return applyOperatorSelection(e, operator, () =>
            input.setSelectionRange(caret, caret))
    })
}

/** Forget an armed character command: Escape or a non-character key.
 * Cancels a pending operator too: d f Escape must leave neither the
 * capture nor the operator armed. */
export function vim_char_cancel(e?: HTMLElement): boolean {
    pendingCharKind = null
    if (e) editorOperators.delete(e)
    return true
}

/** Vim ;: repeat the last f/t/F/T in its original direction, moving
 * past the occurrence a t/T already sits next to. */
export const vim_find_repeat = (e: HTMLElement) => findRepeat(e, false)

/** Vim ,: repeat the last find in the opposite direction, every time -
 * enough presses walk past the original starting point. */
export const vim_find_repeat_reverse = (e: HTMLElement) => findRepeat(e, true)

/** >> and << (and visual > and <): change the nesting of the list item
 * under the caret by giving the page its own Tab or Shift-Tab, as Jira's
 * editor does interactively. Outside lists, or for pages that ignore
 * the key, decline: inserting tab characters into rich text would be
 * wrong. */
function dispatchListKey(e: HTMLElement, shift: boolean): boolean {
    const selection = e.ownerDocument.getSelection()
    if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
    // Resolve the list item from the caret's DOM point, not the block
    // model: a line that already has a nested list is no longer a leaf
    // block, but the page still needs its own Tab at that caret.
    const focus = selection.focusNode
    const element = focus.nodeType === Node.ELEMENT_NODE
        ? focus as Element
        : focus.parentElement
    const item = element?.closest("li")
    if (!item || item === e || !e.contains(item)) return false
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

/** The blocks a visual selection spans, in document order: the selected
 * line range in linewise mode, or every block from the anchor's to the
 * focus's for a character selection. */
function visualSelectionBlocks(e: HTMLElement): HTMLElement[] {
    const blocks = editorBlocks(e)
    const state = lineSelections.get(e)
    if (state) {
        const { first, last } = lineSelectionBounds(state, blocks.length)
        return blocks.slice(first, last + 1)
    }
    const selection = e.ownerDocument.getSelection()
    if (!selection?.anchorNode || !selection.focusNode) return []
    const containing = (node: Node) =>
        blocks.findIndex(block => block === node || block.contains(node))
    const anchor = containing(selection.anchorNode)
    const focus = containing(selection.focusNode)
    if (anchor < 0 || focus < 0) return []
    return blocks.slice(Math.min(anchor, focus), Math.max(anchor, focus) + 1)
}

/** Visual > and < indent every line the selection spans one at a time,
 * collapsing to each line's start so the page's Tab cannot renest the
 * whole selection. Lines are processed bottom-up for indent and
 * top-down for outdent, so restructuring one line does not move the
 * ones still to do; a line the page re-rendered away is skipped. The
 * caret returns to the selection's first line, as in Vim. */
function visualIndent(
    e: HTMLElement,
    shift: boolean,
): boolean | Promise<boolean> {
    if (!e || !e.isContentEditable) return false
    const targets = visualSelectionBlocks(e)
    if (!targets.length) return false
    const ordered = shift ? targets : targets.slice().reverse()
    return (async () => {
        let changed = false
        for (const block of ordered) {
            if (!block.isConnected || !e.contains(block)) continue
            const selection = e.ownerDocument.getSelection()
            const [node, offset] = blockBoundary(block, false)
            if (!node || !e.contains(node)) continue
            selection.setBaseAndExtent(node, offset, node, offset)
            // Let the page read the collapsed caret before the key arrives.
            await new Promise<void>(resolve => setTimeout(resolve, 0))
            if (dispatchListKey(e, shift)) changed = true
            // Let the page finish any re-render before the next line.
            await new Promise<void>(resolve => setTimeout(resolve, 0))
        }
        const first = targets[0]
        if (first.isConnected && e.contains(first)) {
            const selection = e.ownerDocument.getSelection()
            const [node, offset] = blockBoundary(first, false)
            if (node && e.contains(node))
                selection.setBaseAndExtent(node, offset, node, offset)
        }
        return changed
    })()
}

/** Visual > : indent every selected line. */
export const visual_indent = (e: HTMLElement) => visualIndent(e, false)

/** Visual < : outdent every selected line. */
export const visual_outdent = (e: HTMLElement) => visualIndent(e, true)

/** Visual line > : indent every selected line. */
export const visual_line_indent = (e: HTMLElement) => visualIndent(e, false)

/** Visual line < : outdent every selected line. */
export const visual_line_outdent = (e: HTMLElement) => visualIndent(e, true)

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
        const caret = inputCaret(input)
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
        const caret = inputCaret(input)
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

/** Apply a pending operator whose motion has already selected its
 * range: yank it and restore the caret, or delete it (keeping the
 * change start for c). Consumes the operator on every path. */
function applyOperatorSelection(
    e: HTMLElement,
    operator: "d" | "c" | "y",
    restore: () => void,
): "d" | "c" | YankResult | null {
    if (operator === "y") {
        const text = visual_yank(e)
        restore()
        editorOperators.delete(e)
        return text === null ? null : { operator: "y", text, linewise: false }
    }
    const changePoint = operator === "c" && e.isContentEditable ? rangeStartPoint(e) : null
    const deletion = visual_delete(e)
    if (!deletion) {
        editorOperators.delete(e)
        return null
    }
    if (changePoint) keepChangeCaret(e, changePoint, deletion)
    editorOperators.delete(e)
    return operator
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
    return applyOperatorSelection(e, operator, () => {
        if (selection && originalNode)
            selection.setBaseAndExtent(originalNode, originalOffset, originalNode, originalOffset)
        else if (originalPosition !== null)
            applyToElem(e, input => input.setSelectionRange(originalPosition, originalPosition))
    })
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
        const caret = inputCaret(input)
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
        const caret = inputCaret(input)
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
