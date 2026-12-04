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
    getContentEditableValues,
    setContentEditableValues,
    wrap_input,
    needs_text,
    getWordBoundaries,
    wordAfterPos,
    rot13_helper,
    jumble_helper
} from "@src/lib/editor_utils"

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

type VimMotion =
    | "line_start"
    | "line_first_nonblank"
    | "line_end"
    | "word_end"
    | "big_word_end"
    | "backward_word_end"
    | "backward_big_word_end"
    | "matching_bracket"
    | "previous_paragraph"
    | "next_paragraph"
    | "document_start"
    | "document_end"
    | "half_page_up"
    | "half_page_down"

const vimMotions = new Set<string>([
    "line_start",
    "line_first_nonblank",
    "line_end",
    "word_end",
    "big_word_end",
    "backward_word_end",
    "backward_big_word_end",
    "matching_bracket",
    "previous_paragraph",
    "next_paragraph",
    "document_start",
    "document_end",
    "half_page_up",
    "half_page_down",
])

function lineBounds(text: string, caret: number): [number, number] {
    const start = text.lastIndexOf("\n", Math.max(0, caret - 1)) + 1
    const newline = text.indexOf("\n", caret)
    return [start, newline < 0 ? text.length : newline]
}

/** Line end without editor-managed zero-width placeholders. */
function visibleLineEnd(text: string, caret: number): number {
    let end = lineBounds(text, caret)[1]
    while (end > caret && text[end - 1] === placeholderChar) end--
    return end
}

function firstNonBlank(text: string, start: number, end: number): number {
    while (start < end && (text[start] === " " || text[start] === "\t")) start++
    return start
}

function vimWordRuns(text: string, start: number, end: number, big: boolean): TextPair[] {
    const kindOf = (char: string) => big ? (/\s/.test(char) ? 0 : 1) : vimWordClass(char)
    const runs: TextPair[] = []
    let position = start
    while (position < end) {
        if (kindOf(text[position]) === 0) {
            position++
            continue
        }
        const runStart = position
        const kind = kindOf(text[position])
        while (position < end && kindOf(text[position]) === kind) position++
        runs.push([runStart, position])
    }
    return runs
}

function wordEndTarget(text: string, caret: number, big: boolean): number {
    let [lineStart, lineEnd] = lineBounds(text, caret)
    let search = caret
    while (true) {
        const run = vimWordRuns(text, lineStart, lineEnd, big)
            .find(([, end]) => end > search)
        if (run) return run[1]
        if (lineEnd >= text.length) return caret
        lineStart = lineEnd + 1
        const newline = text.indexOf("\n", lineStart)
        lineEnd = newline < 0 ? text.length : newline
        search = lineStart - 1
    }
}

function backwardWordEndTarget(text: string, caret: number, big: boolean): number {
    let [lineStart, lineEnd] = lineBounds(text, caret)
    let search = caret
    while (true) {
        const previous = vimWordRuns(text, lineStart, lineEnd, big)
            .filter(([, end]) => end < search)
            .pop()
        if (previous) return previous[1]
        if (lineStart === 0) return lineStart
        lineEnd = lineStart - 1
        lineStart = text.lastIndexOf("\n", lineEnd - 1) + 1
        search = lineEnd + 1
    }
}

function textLineSpans(text: string): TextPair[] {
    const spans: TextPair[] = []
    let start = 0
    while (start <= text.length) {
        const newline = text.indexOf("\n", start)
        const end = newline < 0 ? text.length : newline
        spans.push([start, end])
        if (newline < 0) break
        start = newline + 1
    }
    return spans
}

function paragraphStarts(text: string): number[] {
    const starts = [0]
    const spans = textLineSpans(text)
    let previousBlank = false
    for (let i = 0; i < spans.length; i++) {
        const [start, end] = spans[i]
        const blank = !text.slice(start, end).trim()
        if (i > 0 && previousBlank && !blank) starts.push(start)
        previousBlank = blank
    }
    return starts
}

function textParagraphTarget(text: string, caret: number, direction: "forward" | "backward"): number {
    const starts = paragraphStarts(text)
    const currentStart = starts.filter(start => start <= caret).pop() ?? 0
    if (direction === "forward")
        return starts.find(start => start > currentStart) ?? text.length
    if (caret > currentStart) return currentStart
    return starts.filter(start => start < currentStart).pop() ?? 0
}

function lineMoveTarget(text: string, caret: number, delta: number): number {
    const spans = textLineSpans(text)
    const index = spans.findIndex(([start, end]) => caret >= start && caret <= end)
    const current = index < 0 ? 0 : index
    const column = caret - spans[current][0]
    const target = spans[Math.max(0, Math.min(spans.length - 1, current + delta))]
    return Math.min(target[0] + column, target[1])
}

function topLevelBlocks(e: HTMLElement): HTMLElement[] {
    const blocks = Array.from(e.children).filter(
        (child): child is HTMLElement =>
            child instanceof HTMLElement && child.matches(blockSelector),
    )
    return blocks.length ? blocks : [e]
}

function selectionOffsetAt(e: HTMLElement, node: Node, offset: number): number {
    const selection = e.ownerDocument.getSelection()
    const anchorNode = selection.anchorNode
    const anchorOffset = selection.anchorOffset
    const focusNode = selection.focusNode
    const focusOffset = selection.focusOffset
    selection.setBaseAndExtent(node, offset, node, offset)
    const [, start] = getContentEditableValues(e)
    if (anchorNode && focusNode)
        selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
    else
        selection.setBaseAndExtent(e, 0, e, 0)
    return start ?? 0
}

function bracketTarget(text: string, caret: number): number | null {
    const [, lineEnd] = lineBounds(text, caret)
    let index = -1
    for (let i = caret; i < lineEnd; i++)
        if ("()[]{}".includes(text[i])) {
            index = i
            break
        }
    if (index < 0) return null
    const char = text[index]
    const opens = "([{"
    const closes = ")]}"
    let match = -1
    if (opens.includes(char)) {
        const close = closes[opens.indexOf(char)]
        let depth = 0
        for (let i = index; i < text.length; i++) {
            if (text[i] === char) depth++
            else if (text[i] === close && --depth === 0) {
                match = i
                break
            }
        }
    } else {
        const open = opens[closes.indexOf(char)]
        let depth = 0
        for (let i = index; i >= 0; i--) {
            if (text[i] === char) depth++
            else if (text[i] === open && --depth === 0) {
                match = i
                break
            }
        }
    }
    if (match < 0) return null
    return match < caret ? match : match + 1
}

function motionTarget(
    text: string,
    caret: number,
    motion: VimMotion | string,
): number | null {
    switch (motion) {
        case "line_start": {
            return lineBounds(text, caret)[0]
        }
        case "line_first_nonblank": {
            const [start, end] = lineBounds(text, caret)
            return firstNonBlank(text, start, end)
        }
        case "line_end":
            return visibleLineEnd(text, caret)
        case "word_end":
            return wordEndTarget(text, caret, false)
        case "big_word_end":
            return wordEndTarget(text, caret, true)
        case "backward_word_end":
            return backwardWordEndTarget(text, caret, false)
        case "backward_big_word_end":
            return backwardWordEndTarget(text, caret, true)
        case "matching_bracket":
            return bracketTarget(text, caret)
        case "previous_paragraph":
            return textParagraphTarget(text, caret, "backward")
        case "next_paragraph":
            return textParagraphTarget(text, caret, "forward")
        case "document_start":
            return 0
        case "document_end":
            return text.length
        case "half_page_up":
            return lineMoveTarget(text, caret, -10)
        case "half_page_down":
            return lineMoveTarget(text, caret, 10)
        default:
            return null
    }
}

function contentEditablePoint(e: HTMLElement, offset: number): [Node, number] {
    if (offset <= 0) return blockBoundary(editorBlocks(e)[0], false)
    const [text] = getContentEditableValues(e)
    if (text === null || offset >= text.length) {
        const blocks = editorBlocks(e)
        return blockBoundary(blocks[blocks.length - 1], true)
    }
    setContentEditableValues(e, null, offset, offset)
    const selection = e.ownerDocument.getSelection()
    return [selection.focusNode, selection.focusOffset]
}

function setContentEditableOffsets(e: HTMLElement, start: number, end: number): boolean {
    const selection = e.ownerDocument.getSelection()
    if (!selection) return false
    const [startNode, startOffset] = contentEditablePoint(e, start)
    const [endNode, endOffset] = contentEditablePoint(e, end)
    if (!startNode || !endNode) return false
    selection.setBaseAndExtent(startNode, startOffset, endNode, endOffset)
    return true
}

function setContentEditableSelection(
    e: HTMLElement,
    anchorOffset: number,
    focusOffset: number,
): boolean {
    return setContentEditableOffsets(e, anchorOffset, focusOffset)
}

/**
 * Block-local caret model. Line, word-end and document motions work on the
 * raw text of the caret's block: one TreeWalker pass, O(block), without the
 * whole-document selection renders the global offset machinery needs.
 * Raw means: whitespace is not collapsed, hard breaks are newlines, a
 * trailing <br> and editor placeholder text (see isPlaceholderText) are
 * invisible, like their rendering.
 */
interface BlockSegment {
    node: Node
    start: number
    length: number
    isBr: boolean
}

interface BlockCaretModel {
    block: HTMLElement
    text: string
    textOffset: number
    focusNode: Node
    focusOffset: number
}

interface BlockPoint {
    block: HTMLElement
    offset: number
}

const blockLocalMotions = new Set([
    "line_start",
    "line_first_nonblank",
    "line_end",
    "word_end",
    "big_word_end",
    "backward_word_end",
    "backward_big_word_end",
    "previous_paragraph",
    "next_paragraph",
    "half_page_up",
    "half_page_down",
    "matching_bracket",
    "document_start",
    "document_end",
])

function buildBlockText(
    block: HTMLElement,
    caret?: { node: Node; offset: number },
): { text: string; segments: BlockSegment[]; caretTextOffset: number } {
    const segments: BlockSegment[] = []
    let caretTextOffset = -1
    let length = 0
    const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            const text = node as Text
            if (isPlaceholderText(text)) {
                if (caret && node === caret.node) caretTextOffset = length
                return
            }
            if (caret && node === caret.node)
                caretTextOffset = length + Math.min(caret.offset, text.length)
            segments.push({ node, start: length, length: text.length, isBr: false })
            length += text.length
            return
        }
        if (node.nodeType === Node.ELEMENT_NODE) {
            const element = node as Element
            if (element.nodeName === "BR") {
                if (caret && node === caret.node) caretTextOffset = length
                segments.push({ node, start: length, length: 1, isBr: true })
                length += 1
                return
            }
            const children = element.childNodes
            for (let i = 0; i < children.length; i++) {
                if (caret && node === caret.node && i === caret.offset)
                    caretTextOffset = length
                walk(children[i])
            }
            if (caret && node === caret.node && caret.offset === children.length)
                caretTextOffset = length
        }
    }
    walk(block)
    // A single trailing <br> renders no line of its own.
    if (segments.length && segments[segments.length - 1].isBr) {
        segments.pop()
        length -= 1
    }
    if (caretTextOffset > length) caretTextOffset = length
    let text = ""
    for (const segment of segments)
        text += segment.isBr ? "\n" : (segment.node as Text).textContent
    return { text, segments, caretTextOffset }
}

/** The caret as its block, that block's raw text and the offset within it. */
function blockCaret(e: HTMLElement): BlockCaretModel | null {
    const selection = e.ownerDocument.getSelection()
    if (!selection?.focusNode || !e.contains(selection.focusNode)) return null
    const node = selection.focusNode === e
        ? e.childNodes[selection.focusOffset] || e.childNodes[selection.focusOffset - 1]
        : selection.focusNode
    const block = editorBlocks(e).find(candidate =>
        candidate === node || candidate.contains(node))
    if (!block) return null
    const model = buildBlockText(block, {
        node: selection.focusNode,
        offset: selection.focusOffset,
    })
    if (model.caretTextOffset < 0) return null
    return {
        block,
        text: model.text,
        textOffset: model.caretTextOffset,
        focusNode: selection.focusNode,
        focusOffset: selection.focusOffset,
    }
}

/** DOM position for an offset in a block's raw text. */
function blockPointToDom(block: HTMLElement, offset: number): [Node, number] {
    const { text, segments } = buildBlockText(block)
    if (offset <= 0) {
        const first = segments[0]
        return first && !first.isBr ? [first.node, 0] : blockBoundary(block, false)
    }
    if (offset >= text.length) {
        const last = segments[segments.length - 1]
        if (last && !last.isBr) return [last.node, last.length]
        return blockBoundary(block, true)
    }
    for (const segment of segments) {
        if (offset < segment.start + segment.length) {
            if (segment.isBr) {
                const parent = segment.node.parentNode
                return [parent, Array.prototype.indexOf.call(parent.childNodes, segment.node)]
            }
            return [segment.node, offset - segment.start]
        }
    }
    return blockBoundary(block, true)
}

/** Vim e/E: end of the next word, crossing blocks when this one runs out. */
function blockWordEndTarget(
    e: HTMLElement,
    model: BlockCaretModel,
    big: boolean,
): BlockPoint | null {
    const blocks = editorBlocks(e)
    let index = blocks.indexOf(model.block)
    if (index < 0) return null
    let text = model.text
    let caret = model.textOffset
    while (index < blocks.length) {
        const target = wordEndTarget(text, caret, big)
        if (target !== caret) return { block: blocks[index], offset: target }
        index++
        if (index >= blocks.length) break
        text = buildBlockText(blocks[index]).text
        caret = 0
    }
    return null
}

/** Vim ge/gE: end of the previous word, crossing blocks backward. */
function blockBackwardWordEndTarget(
    e: HTMLElement,
    model: BlockCaretModel,
    big: boolean,
): BlockPoint | null {
    const blocks = editorBlocks(e)
    let index = blocks.indexOf(model.block)
    if (index < 0) return null
    let text = model.text
    let caret = model.textOffset
    while (index >= 0) {
        const target = backwardWordEndTarget(text, caret, big)
        if (target !== caret) return { block: blocks[index], offset: target }
        index--
        if (index < 0) break
        text = buildBlockText(blocks[index]).text
        caret = text.length
    }
    return null
}

/** Vim { and }: start of this or the neighbouring top-level block. */
function blockParagraphTarget(
    e: HTMLElement,
    model: BlockCaretModel,
    direction: "forward" | "backward",
): BlockPoint | null {
    const blocks = topLevelBlocks(e)
    const index = blocks.findIndex(block =>
        block === model.block || block.contains(model.block))
    if (index < 0) return null
    if (direction === "forward") {
        const next = blocks[index + 1]
        if (next) return { block: next, offset: 0 }
        const last = blocks[blocks.length - 1]
        return { block: last, offset: buildBlockText(last).text.length }
    }
    // Already at the start of this block: the previous block's start instead.
    const current = buildBlockText(blocks[index], {
        node: model.focusNode,
        offset: model.focusOffset,
    })
    if (current.caretTextOffset > 0) return { block: blocks[index], offset: 0 }
    const previous = blocks[index - 1]
    return previous ? { block: previous, offset: 0 } : { block: blocks[0], offset: 0 }
}

/** Vim C-u and C-d: ten top-level blocks up or down. */
function blockHalfPagePoint(
    e: HTMLElement,
    model: BlockCaretModel,
    delta: number,
): BlockPoint | null {
    const blocks = topLevelBlocks(e)
    const index = blocks.findIndex(block =>
        block === model.block || block.contains(model.block))
    if (index < 0) return null
    const target = index + delta
    if (target < 0) return { block: blocks[0], offset: 0 }
    if (target >= blocks.length) {
        const last = blocks[blocks.length - 1]
        return { block: last, offset: buildBlockText(last).text.length }
    }
    return { block: blocks[target], offset: 0 }
}

/** Block-local target for a motion of the block-local family. */
function blockMotionTarget(
    e: HTMLElement,
    model: BlockCaretModel,
    motion: string,
): BlockPoint | null {
    switch (motion) {
        case "line_start":
            return { block: model.block, offset: lineBounds(model.text, model.textOffset)[0] }
        case "line_first_nonblank": {
            const [start, end] = lineBounds(model.text, model.textOffset)
            return { block: model.block, offset: firstNonBlank(model.text, start, end) }
        }
        case "line_end":
            return { block: model.block, offset: lineBounds(model.text, model.textOffset)[1] }
        case "word_end":
        case "big_word_end":
            return blockWordEndTarget(e, model, motion === "big_word_end")
        case "backward_word_end":
        case "backward_big_word_end":
            return blockBackwardWordEndTarget(e, model, motion === "backward_big_word_end")
        case "previous_paragraph":
            return blockParagraphTarget(e, model, "backward")
        case "next_paragraph":
            return blockParagraphTarget(e, model, "forward")
        case "half_page_up":
            return blockHalfPagePoint(e, model, -10)
        case "half_page_down":
            return blockHalfPagePoint(e, model, 10)
        case "matching_bracket": {
            // Pairs can span blocks: search the whole-editor raw text.
            const global = editorTextModel(e, model)
            if (!global) return null
            const target = bracketTarget(global.text, global.caret)
            return target === null ? null : globalPoint(global, target)
        }
        case "document_start":
            return { block: editorBlocks(e)[0], offset: 0 }
        case "document_end": {
            const blocks = editorBlocks(e)
            const last = blocks[blocks.length - 1]
            return { block: last, offset: buildBlockText(last).text.length }
        }
        default:
            return null
    }
}

/** Place the collapsed caret at a block-local point. */
function setBlockCaret(e: HTMLElement, point: BlockPoint): boolean {
    const [node, offset] = blockPointToDom(point.block, point.offset)
    if (!node || !e.contains(node)) return false
    const selection = e.ownerDocument.getSelection()
    selection.setBaseAndExtent(node, offset, node, offset)
    return true
}

/**
 * Raw text of the whole editor, built from block texts joined by newlines.
 * One TreeWalker per block, no selection renders. Serves the few semantics
 * that span blocks (quote and paren pairs, %) which block-local text cannot
 * express. Offsets in this text map back to blocks via blockStarts.
 */
function editorTextModel(
    e: HTMLElement,
    model: BlockCaretModel,
): { text: string; blocks: HTMLElement[]; blockStarts: number[]; caret: number } | null {
    const blocks = editorBlocks(e)
    const index = blocks.indexOf(model.block)
    if (index < 0) return null
    const blockStarts: number[] = []
    let text = ""
    for (const block of blocks) {
        blockStarts.push(text.length)
        text += buildBlockText(block).text + "\n"
    }
    return {
        text,
        blocks,
        blockStarts,
        caret: blockStarts[index] + model.textOffset,
    }
}

/** Map an offset in the whole-editor raw text to a block-local point. */
function globalPoint(
    global: { blocks: HTMLElement[]; blockStarts: number[] },
    offset: number,
): BlockPoint {
    let index = 0
    for (let i = 0; i < global.blockStarts.length; i++) {
        if (global.blockStarts[i] <= offset) index = i
        else break
    }
    const block = global.blocks[index]
    const text = buildBlockText(block).text
    return { block, offset: Math.max(0, Math.min(offset - global.blockStarts[index], text.length)) }
}

/** DOM position for an offset in the whole-editor raw text. */
function globalPointToDom(
    global: { blocks: HTMLElement[]; blockStarts: number[] },
    offset: number,
): [Node, number] {
    const point = globalPoint(global, offset)
    return blockPointToDom(point.block, point.offset)
}

/** Move the caret to a Vim motion target in input mode. */
export function vim_motion(e: HTMLElement, motion?: string): boolean {
    if (!e || !motion || !vimMotions.has(motion)) return false
    if (e.isContentEditable) {
        if (blockLocalMotions.has(motion)) {
            const model = blockCaret(e)
            if (!model) return false
            const point = blockMotionTarget(e, model, motion)
            if (point === null ||
                (point.block === model.block && point.offset === model.textOffset))
                return false
            return setBlockCaret(e, point)
        }
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        const [text] = getContentEditableValues(e)
        if (text === null) return false
        const caret = selectionOffsetAt(e, selection.focusNode, selection.focusOffset)
        const target = motionTarget(text, caret, motion)
        if (target === null || target === caret) return false
        return setContentEditableOffsets(e, target, target)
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
        if (blockLocalMotions.has(motion)) {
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
        const [text] = getContentEditableValues(e)
        if (text === null) return false
        const anchor = selectionOffsetAt(e, selection.anchorNode, selection.anchorOffset)
        const focus = selectionOffsetAt(e, selection.focusNode, selection.focusOffset)
        const target = motionTarget(text, focus, motion)
        if (target === null || target === focus) return false
        return setContentEditableSelection(e, anchor, target)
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

export function delete_to_line_end(e: HTMLElement): boolean {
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
        return e.ownerDocument.execCommand("insertText", false, "")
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

function lineUnit(block: HTMLElement): HTMLElement {
    const item = block.closest("li")
    return item && item !== block ? item : block
}

export function delete_line(e: HTMLElement): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        const node = selection.focusNode === e
            ? e.childNodes[selection.focusOffset] || e.childNodes[selection.focusOffset - 1]
            : selection.focusNode
        const block = editorBlocks(e).find(candidate =>
            candidate === node || candidate.contains(node))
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
        if (!e.ownerDocument.execCommand("delete")) return false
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

function visualLinePosition(text: string, focus: number, direction: "forward" | "backward"): number {
    const lineStart = text.lastIndexOf("\n", focus - 1) + 1
    const column = focus - lineStart
    if (direction === "backward") {
        if (lineStart === 0) return focus
        const previousEnd = lineStart - 1
        const previousStart = text.lastIndexOf("\n", previousEnd - 1) + 1
        return Math.min(previousEnd, previousStart + column)
    }
    const lineEnd = text.indexOf("\n", focus)
    if (lineEnd < 0) return focus
    const nextStart = lineEnd + 1
    const nextEnd = text.indexOf("\n", nextStart)
    return Math.min(nextEnd < 0 ? text.length : nextEnd, nextStart + column)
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

type TextPair = [number, number]

function escapedAt(text: string, index: number): boolean {
    let slashes = 0
    for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) slashes++
    return slashes % 2 !== 0
}

function closestPair(text: string, caret: number, pairs: TextPair[]): TextPair | null {
    const enclosing = pairs
        .filter(([open, close]) => open <= caret && caret <= close + 1)
        .sort((a, b) => (a[1] - a[0]) - (b[1] - b[0]))[0]
    if (enclosing) return enclosing

    const nextLine = text.indexOf("\n", caret)
    const lineEnd = nextLine < 0 ? text.length : nextLine
    return pairs
        .filter(([open]) => caret <= open && open < lineEnd)
        .sort((a, b) => a[0] - b[0])[0] || null
}

function quotePair(text: string, caret: number): TextPair | null {
    const pairs: Array<[number, number]> = []
    let ascii: number | null = null
    let curly: number | null = null
    for (let i = 0; i < text.length; i++) {
        const char = text[i]
        if (char !== '"' && char !== "“" && char !== "”") continue
        if (escapedAt(text, i)) continue
        if (char === '"') {
            if (ascii === null) ascii = i
            else {
                pairs.push([ascii, i])
                ascii = null
            }
        } else if (char === "“") {
            if (curly === null) curly = i
        } else if (curly !== null) {
            pairs.push([curly, i])
            curly = null
        }
    }

    return closestPair(text, caret, pairs)
}

function parenPair(text: string, caret: number): TextPair | null {
    const pairs: TextPair[] = []
    const openings: number[] = []
    for (let i = 0; i < text.length; i++) {
        if ((text[i] !== "(" && text[i] !== ")") || escapedAt(text, i)) continue
        if (text[i] === "(") openings.push(i)
        else if (openings.length) pairs.push([openings.pop(), i])
    }
    return closestPair(text, caret, pairs)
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

function wordTextBounds(text: string, caret: number, around: boolean, big = false, selected = false): TextPair | null {
    const lineStart = text.lastIndexOf("\n", caret - 1) + 1
    const newline = text.indexOf("\n", caret)
    const lineEnd = newline < 0 ? text.length : newline
    const kindOf = (char: string) => big ? /\s/.test(char) ? 0 : 1 : vimWordClass(char)
    let position = selected && caret > lineStart &&
        (caret >= lineEnd || kindOf(text[caret]) === 0) &&
        kindOf(text[caret - 1]) !== 0 ? caret - 1 : caret
    while (position < lineEnd && kindOf(text[position]) === 0) position++
    if (position === lineEnd) {
        position = caret - 1
        while (position >= lineStart && kindOf(text[position]) === 0) position--
    }
    if (position < lineStart || position >= lineEnd) return null
    const kind = kindOf(text[position])
    let start = position
    let end = position + 1
    while (start > lineStart && kindOf(text[start - 1]) === kind) start--
    while (end < lineEnd && kindOf(text[end]) === kind) end++
    if (around) {
        const wordEnd = end
        while (end < lineEnd && (text[end] === " " || text[end] === "\t")) end++
        if (end === wordEnd)
            while (start > lineStart && (text[start - 1] === " " || text[start - 1] === "\t")) start--
    }
    return [start, end]
}

export const visual_inside_word = (e: HTMLElement) =>
    visualTextRange(e, (text, caret, selected) => wordTextBounds(text, caret, false, false, selected))
export const visual_around_word = (e: HTMLElement) =>
    visualTextRange(e, (text, caret, selected) => wordTextBounds(text, caret, true, false, selected))
export const visual_inside_big_word = (e: HTMLElement) =>
    visualTextRange(e, (text, caret, selected) => wordTextBounds(text, caret, false, true, selected))
export const visual_around_big_word = (e: HTMLElement) =>
    visualTextRange(e, (text, caret, selected) => wordTextBounds(text, caret, true, true, selected))

const lineSelections = new WeakMap<HTMLElement, { anchor: number; focus: number; reversed?: boolean }>()
const blockSelector = "p,h1,h2,h3,h4,h5,h6,div,li,pre,blockquote"

function editorBlocks(e: HTMLElement): HTMLElement[] {
    const blocks = Array.from(e.querySelectorAll<HTMLElement>(blockSelector))
        .filter(block => !block.querySelector(blockSelector))
    return blocks.length ? blocks : [e]
}

function lineStarts(text: string): number[] {
    const starts = [0]
    for (let i = 0; i < text.length; i++)
        if (text[i] === "\n") starts.push(i + 1)
    return starts
}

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
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return false
        const node = selection.focusNode === e
            ? e.childNodes[selection.focusOffset] || e.childNodes[selection.focusOffset - 1]
            : selection.focusNode
        index = editorBlocks(e).findIndex(block => block === node || block.contains(node))
        if (index < 0) return false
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
// Zero-width placeholders that editors manage themselves (ProseMirror's
// Firefox hack after trailing hard breaks) act as separators: deleting them
// makes the editor's DOM diverge from its model.
function vimWordClass(char: string): number {
    if (char === "\u200b" || /\s/.test(char)) return 0
    return /[\p{L}\p{M}\p{N}_]/u.test(char) ? 1 : 2
}

function vim_word_native(
    e: HTMLElement,
    direction: "forward" | "backward",
    plain: (e: HTMLElement) => boolean,
): boolean {
    if (!e?.isContentEditable) return plain(e)
    const selection = e.ownerDocument.getSelection()
    if (!selection?.anchorNode || !e.contains(selection.anchorNode)) return false
    if (!selection.isCollapsed) {
        const range = selection.getRangeAt(0)
        selection.collapse(range.startContainer, range.startOffset)
    }
    const initialNode = selection.anchorNode
    const initialOffset = selection.anchorOffset

    const peek = (): { char: string; node: Node; offset: number } | null => {
        const node = selection.anchorNode
        const offset = selection.anchorOffset
        selection.modify("extend", direction, "character")
        const target = selection.focusNode
        const targetOffset = selection.focusOffset
        const moved =
            target &&
            e.contains(target) &&
            (target !== node || selection.focusOffset !== offset)
        const char = moved ? selection.toString() || "\n" : null
        selection.setBaseAndExtent(node, offset, node, offset)
        return char === null ? null : { char, node: target, offset: targetOffset }
    }

    const step = (next: { node: Node; offset: number }): boolean => {
        const node = selection.anchorNode
        const offset = selection.anchorOffset
        selection.modify("move", direction, "character")
        if (
            !selection.anchorNode ||
            !e.contains(selection.anchorNode) ||
            (selection.anchorNode === node && selection.anchorOffset === offset)
        ) {
            if (
                e.contains(next.node) &&
                (next.node !== node || next.offset !== offset)
            ) {
                const boundary =
                    next.node !== node && next.node.nodeType === 3
                        ? direction === "forward" ? 0 : next.node.textContent.length
                        : next.offset
                selection.setBaseAndExtent(next.node, boundary, next.node, boundary)
                return true
            }
            selection.setBaseAndExtent(node, offset, node, offset)
            return false
        }
        if (
            selection.anchorNode !== node &&
            selection.anchorNode.nodeType === 3
        ) {
            const target = selection.anchorNode
            const boundary = direction === "forward" ? 0 : target.textContent.length
            selection.setBaseAndExtent(target, boundary, target, boundary)
        }
        return true
    }

    if (direction === "forward") {
        let next = peek()
        const kind = next ? vimWordClass(next.char) : 0
        if (kind !== 0)
            while (next && vimWordClass(next.char) === kind && step(next))
                next = peek()
        while (next && vimWordClass(next.char) === 0 && step(next))
            next = peek()
        if (
            next &&
            vimWordClass(next.char) !== 0 &&
            next.node !== selection.anchorNode &&
            next.node.nodeType === 3
        )
            selection.setBaseAndExtent(next.node, 0, next.node, 0)
    } else {
        let next = peek()
        while (next && vimWordClass(next.char) === 0 && step(next)) next = peek()
        if (!next) {
            selection.setBaseAndExtent(
                initialNode,
                initialOffset,
                initialNode,
                initialOffset,
            )
            // A soft-wrap boundary can change visual caret position without
            // changing the DOM offset, so use rendered text in that case.
            return plain(e)
        } else {
            const kind = vimWordClass(next.char)
            while (next && vimWordClass(next.char) === kind && step(next)) next = peek()
        }
    }
    return true
}

function vimWordTarget(text: string, start: number, direction: "forward" | "backward"): number {
    if (direction === "backward") {
        let position = start - 1
        while (position >= 0 && vimWordClass(text[position]) === 0) position--
        if (position < 0) return start
        const kind = vimWordClass(text[position])
        while (position > 0 && vimWordClass(text[position - 1]) === kind) position--
        return position
    }
    let position = start
    if (position < text.length) {
        const kind = vimWordClass(text[position])
        while (
            kind !== 0 &&
            position < text.length &&
            vimWordClass(text[position]) === kind
        )
            position++
    }
    while (position < text.length && vimWordClass(text[position]) === 0)
        position++
    return position
}

/** Move to the start of the next word, as in Vim's `w`. */
const vim_forward_word_plain = wrap_input((text, start) => [
    null, vimWordTarget(text, start, "forward"), null,
])

/** Move to the start of this or the preceding word, as in Vim's `b`. */
const vim_backward_word_plain = wrap_input((text, start) => [
    null, vimWordTarget(text, start, "backward"), null,
])

export const vim_forward_word = (e: HTMLElement) =>
    vim_word_native(e, "forward", vim_forward_word_plain)

export const vim_backward_word = (e: HTMLElement) =>
    vim_word_native(e, "backward", vim_backward_word_plain)

function visualWord(e: HTMLElement, direction: "forward" | "backward"): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return false
        const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
        selection.collapse(focusNode, focusOffset)
        const plain = direction === "forward" ? vim_forward_word_plain : vim_backward_word_plain
        if (!vim_word_native(e, direction, plain)) {
            selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
            return false
        }
        selection.setBaseAndExtent(anchorNode, anchorOffset,
            selection.anchorNode, selection.anchorOffset)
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
export function visual_delete(e: HTMLElement): boolean {
    if (!e) return false
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode || selection.isCollapsed ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return false
        return e.ownerDocument.execCommand("insertText", false, "")
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return false
        if (input.selectionStart === null || input.selectionStart === input.selectionEnd) return false
        return input.ownerDocument.execCommand("insertText", false, "")
    })
}

/** Read the selected editor text for a clipboard yank without changing it. */
export function visual_yank(e: HTMLElement): string | null {
    if (!e) return null
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode || selection.isCollapsed ||
            !e.contains(selection.anchorNode) || !e.contains(selection.focusNode)) return null
        return selection.toString() || null
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return null
        if (input.selectionStart === null || input.selectionStart === input.selectionEnd) return null
        return input.value.slice(input.selectionStart, input.selectionEnd) || null
    })
}

/** Delete a characterwise selection before returning to insert mode. */
export const visual_change = visual_delete

/** Keep the selected rich-text block in place so replacement text stays in it. */
export function visual_line_change(e: HTMLElement): boolean {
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

/** Copy complete selected editor lines, with a trailing newline for linewise paste. */
export function visual_line_yank(e: HTMLElement): string | null {
    const state = e && lineSelections.get(e)
    if (!state) return null
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.anchorNode || !selection.focusNode) return null
        const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
        const blocks = editorBlocks(e)
        const lines: string[] = []
        for (let i = Math.min(state.anchor, state.focus); i <= Math.max(state.anchor, state.focus); i++) {
            selection.selectAllChildren(blocks[i])
            lines.push(selection.toString().replace(/\n$/, "") + "\n")
        }
        selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
        return lines.join("")
    }
    return applyToElem(e, input => {
        if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return null
        if (input.selectionStart === null || input.selectionStart === input.selectionEnd) return null
        return input.value.slice(input.selectionStart, input.selectionEnd).replace(/\n?$/, "\n")
    })
}

/** Copy the logical line containing the caret, including its newline. */
function yankWholeLine(e: HTMLElement): string | null {
    if (e.isContentEditable) {
        const selection = e.ownerDocument.getSelection()
        if (!selection?.focusNode || !e.contains(selection.focusNode)) return null
        const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
        const node = focusNode === e
            ? e.childNodes[focusOffset] || e.childNodes[focusOffset - 1]
            : focusNode
        const block = editorBlocks(e).find(block => block === node || block.contains(node))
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

function changeWordTarget(text: string, start: number): number {
    let end = vimWordTarget(text, start, "forward")
    if (start >= text.length || vimWordClass(text[start]) === 0) return end
    while (end > start && vimWordClass(text[end - 1]) === 0) end--
    return end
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

/** Apply the pending operator to a Vim motion or text object. */
export function operator_apply(e: HTMLElement, motion?: string): "d" | "c" | YankResult | null {
    const operator = e && editorOperators.get(e)
    if (!operator) return null
    if (operator === "y" && motion === "line") {
        const text = yankWholeLine(e)
        if (text === null) return null
        editorOperators.delete(e)
        return { operator: "y", text, linewise: true }
    }
    if (operator === "d" && motion === "line") {
        editorOperators.delete(e)
        return delete_line(e) ? "d" : null
    }
    if (operator === "c" && motion === "line") return null
    const selection = e.isContentEditable ? e.ownerDocument.getSelection() : null
    const originalNode = selection?.anchorNode
    const originalOffset = selection?.anchorOffset
    const originalPosition = selection ? null : applyToElem(e, input => input.selectionStart)
    const selected = operator === "c" && motion === "w" ? selectChangeWord(e)
        : motion === "w" ? visualWord(e, "forward")
        : motion === "b" ? visualWord(e, "backward")
        : motion === "inside_parens" ? visualTextObject(e, parenPair, false)
        : motion === "around_parens" ? visualTextObject(e, parenPair, true)
        : motion === "inside_quotes" ? visualTextObject(e, quotePair, false)
        : motion === "around_quotes" ? visualTextObject(e, quotePair, true)
        : motion === "inside_word" ? visual_inside_word(e)
        : motion === "around_word" ? visual_around_word(e)
        : motion === "inside_big_word" ? visual_inside_big_word(e)
        : motion === "around_big_word" ? visual_around_big_word(e)
        : motion && vimMotions.has(motion) ? visual_motion(e, motion)
        : false
    if (!selected) return null
    if (operator === "y") {
        const text = visual_yank(e)
        if (selection && originalNode)
            selection.setBaseAndExtent(originalNode, originalOffset, originalNode, originalOffset)
        else if (originalPosition !== null)
            applyToElem(e, input => input.setSelectionRange(originalPosition, originalPosition))
        if (text === null) return null
        editorOperators.delete(e)
        return { operator: "y", text, linewise: false }
    }
    if (!visual_delete(e)) return null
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

function dispatchSyntheticKey(e: HTMLElement, key: string): boolean {
    const focus = e.ownerDocument.activeElement
    const target = focus && (focus === e || e.contains(focus)) ? focus : e
    const event = new KeyboardEvent("keydown", {
        key,
        code: key,
        bubbles: true,
        cancelable: true,
    })
    // A canceling handler, such as Jira's editor, has taken responsibility for
    // the edit. Otherwise the page ignored it and the native path remains.
    return !target.dispatchEvent(event)
}

function blockBoundary(block: HTMLElement, after: boolean): [Node, number] {
    const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    let first: Text | null = null
    let last: Text | null = null
    while (walker.nextNode()) {
        const text = walker.currentNode as Text
        if (!text.length || isPlaceholderText(text)) continue
        first = first || text
        last = text
    }
    if (after)
        return last ? [last, last.length] : [block, block.childNodes.length]
    return first ? [first, 0] : [block, 0]
}

/** Zero-width placeholder that rich editors insert and manage themselves,
 * e.g. ProseMirror's caret hack after a trailing hard break in Firefox.
 * Editing it desynchronizes the editor's DOM from its internal model. */
const placeholderChar = "\u200b"

function isPlaceholderText(node: Text): boolean {
    return node.textContent === placeholderChar
}

function lastEditorBlock(container: HTMLElement): HTMLElement {
    const blocks = editorBlocks(container)
    return blocks[blocks.length - 1] || container
}

function firstEditorBlock(container: HTMLElement): HTMLElement {
    const blocks = editorBlocks(container)
    return blocks[0] || container
}

/** Range end for deleting a whole unit. Text end when the unit ends with
 * text: Firefox strips neighboring whitespace at element-level delete
 * endpoints. Element end after trailing hard breaks and editor placeholders
 * so they are removed with the unit instead of leaking into the block above. */
function unitContentEnd(unit: HTMLElement): [Node, number] {
    const [node, offset] = blockBoundary(unit, true)
    return node !== unit && node === unit.lastChild
        ? [node, offset]
        : [unit, unit.childNodes.length]
}

/**
 * The line immediately above a block, but only when pressing Enter at its end
 * will create a new line in the same context. Reaching from a paragraph into
 * the end of a preceding list or table would create the wrong kind of block.
 */
function previousLineBlock(e: HTMLElement, block: HTMLElement): HTMLElement | null {
    const listItem = block.closest("li")
    if (listItem && listItem !== e) {
        const previousItem = listItem.previousElementSibling
        return previousItem?.tagName === "LI" ? lastEditorBlock(previousItem as HTMLElement) : null
    }
    const blocks = editorBlocks(e)
    const index = blocks.indexOf(block)
    if (index <= 0) return null
    const previous = blocks[index - 1]
    if (previous.closest("li,table")) return null
    return previous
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
        const node = selection.focusNode === e
            ? e.childNodes[selection.focusOffset] || e.childNodes[selection.focusOffset - 1]
            : selection.focusNode
        const block = editorBlocks(e).find(block => block === node || block.contains(node))
        if (!block) return false
        const previous = before ? previousLineBlock(e, block) : null
        return (async () => {
            // Pages such as Jira keep their own editor caret and update it from
            // selectionchange events, not directly from the DOM selection.
            // Move inside text, yield one page turn, then give them the key.
            // For O/P, enter at the end of the line above: native Enter then
            // leaves the page's caret in the new line without needing a
            // synthetic ArrowUp.
            const target = previous || block
            const [boundaryNode, boundaryOffset] =
                blockBoundary(target, previous ? true : !before)
            selection.setBaseAndExtent(boundaryNode, boundaryOffset, boundaryNode, boundaryOffset)
            await new Promise<void>(resolve => setTimeout(resolve, 0))
            if (!selection.focusNode || !e.contains(selection.focusNode)) {
                selection.setBaseAndExtent(...original)
                return false
            }
            const html = e.innerHTML
            const cancelled = dispatchSyntheticKey(e, "Enter")
            if (!cancelled) await new Promise<void>(resolve => setTimeout(resolve, 0))
            if (cancelled || e.innerHTML !== html) {
                if (before && !previous) {
                    // There is no preceding line to split, so Enter at the
                    // start leaves the caret here. Wait for the page to commit
                    // the Enter caret before asking it to move up.
                    await new Promise<void>(resolve => setTimeout(resolve, 0))
                    const focus = selection.focusNode
                    const caretBlock = focus
                        ? editorBlocks(e).find(candidate =>
                            candidate === focus || candidate.contains(focus))
                        : null
                    if (caretBlock?.textContent.trim()) {
                        dispatchSyntheticKey(e, "ArrowUp")
                        // Let the page commit the ArrowUp caret before a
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
