import { contentState } from "@src/content/state_content"
import { MinimalKey } from "@src/lib/keyseq"
import {
    cancelOperator,
    pendingOperator,
    startOperator,
} from "@src/lib/vim/operator"
import {
    armChar,
    cancelChar,
    charParser,
    onModeExit,
} from "@src/parsers/editormodes"

afterEach(() => {
    cancelChar()
    cancelOperator()
    contentState.mode = "normal"
    document.body.innerHTML = ""
})

test("the character parser turns a printable key into the armed command", () => {
    armChar("text.vim_char_apply")
    expect(contentState.mode).toBe("editorchar")
    expect(charParser([new MinimalKey("x")])).toEqual({
        keys: [],
        exstr: "text.vim_char_apply 120",
        isMatch: true,
    })
})

test("the character parser cancels on a non-character", () => {
    armChar("text.vim_char_apply")
    expect(charParser([new MinimalKey("ArrowDown")])).toEqual({
        keys: [],
        exstr: "text.vim_char_cancel",
        isMatch: true,
    })
    // The armed command is gone: a later character cancels instead of
    // running a command with an empty name.
    expect(charParser([new MinimalKey("x")])).toEqual({
        keys: [],
        exstr: "text.vim_char_cancel",
        isMatch: true,
    })
})

test("operator-pending survives the hand-over to character capture", () => {
    const editor = document.createElement("div")
    document.body.append(editor)
    startOperator(editor, "d")

    onModeExit("editoroperator", "editorchar")
    expect(pendingOperator(editor)).toBe("d")
})

test("leaving a transient editor mode clears its state", () => {
    const editor = document.createElement("div")
    document.body.append(editor)
    startOperator(editor, "d")
    armChar("text.vim_char_apply")

    onModeExit("editoroperator", "input")
    expect(pendingOperator(editor)).toBeNull()

    onModeExit("editorchar", "input")
    expect(charParser([new MinimalKey("x")])).toEqual({
        keys: [],
        exstr: "text.vim_char_cancel",
        isMatch: true,
    })
})
