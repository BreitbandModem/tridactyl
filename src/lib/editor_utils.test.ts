import {
    backward_kill_word,
    beginning_of_line,
    unix_word_rubout,
} from "@src/lib/editor"
import {
    applyToElem,
    isHTMLElement,
    isTextArea,
    isTextInput,
} from "@src/lib/editor_utils"
import { delete_under_caret } from "@src/lib/vim/edit"
import { installExecCommand, removeExecCommand } from "@src/lib/vim/test_helpers"

test("beginning_of_line does not expose an intermediate selection", () => {
    const input = document.createElement("input")
    input.value = "query"
    input.setSelectionRange(5, 5)

    const selectionStart = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "selectionStart",
    )
    const observedSelections = []
    Object.defineProperty(input, "selectionStart", {
        get: selectionStart.get,
        set(value) {
            selectionStart.set.call(this, value)
            observedSelections.push([this.selectionStart, this.selectionEnd])
        },
    })

    beginning_of_line(input)

    expect(observedSelections).not.toContainEqual([0, 5])
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 0])
})

test("unix_word_rubout uses letter boundaries", () => {
    const rubout = (value: string, start = value.length, end = start) => {
        const input = document.createElement("input")
        input.value = value
        input.setSelectionRange(start, end)
        unix_word_rubout(input)
        return [input.value, input.selectionStart, input.selectionEnd]
    }

    expect(rubout("some-text-here")).toEqual(["some-text-", 10, 10])
    expect(rubout("some-text-here  ")).toEqual(["some-text-", 10, 10])
    expect(rubout("---")).toEqual(["", 0, 0])
    expect(rubout("   ")).toEqual(["", 0, 0])
    expect(rubout("some-text-here", 5, 9)).toEqual(["some--here", 5, 5])
    expect(rubout("some-text-here", 0)).toEqual(["some-text-here", 0, 0])

    const input = document.createElement("input")
    input.value = "some-text-here"
    input.setSelectionRange(input.value.length, input.value.length)
    backward_kill_word(input)
    expect(input.value).toBe("")
})

afterEach(() => {
    removeExecCommand()
    document.getSelection()?.removeAllRanges()
    document.body.innerHTML = ""
})

test("recognises inputs and textareas by tag, not this realm's constructors", () => {
    const input = document.createElement("input")
    const area = document.createElement("textarea")
    const div = document.createElement("div")
    expect(isTextInput(input)).toBe(true)
    expect(isTextInput(area)).toBe(true)
    expect(isTextArea(area)).toBe(true)
    expect(isTextArea(input)).toBe(false)
    expect(isTextInput(div)).toBe(false)
    expect(isTextInput(null)).toBe(false)
    expect(isHTMLElement(div)).toBe(true)
    expect(isHTMLElement(null)).toBe(false)
})

test("temporarily turns a non-text input into a text input", () => {
    const input = document.createElement("input")
    input.type = "email"
    const seen: string[] = []
    expect(applyToElem(input, e => {
        seen.push((e as HTMLInputElement).type)
        return true
    })).toBe(true)
    expect(seen).toEqual(["text"])
    expect(input.type).toBe("email")
})

// Elements inside a same-origin iframe belong to another Window. `instanceof
// HTMLInputElement` is false for them, which used to make every textarea
// command decline in a frame.
describe("another realm", () => {
    function frameTextarea(value = "alpha"): {
        doc: Document
        editor: HTMLTextAreaElement
    } {
        const frame = document.createElement("iframe")
        document.body.append(frame)
        const doc = frame.contentDocument
        const editor = doc.createElement("textarea")
        editor.id = "editor"
        editor.value = value
        doc.body.append(editor)
        return { doc, editor }
    }

    test("helpers recognise a textarea from an iframe document", () => {
        const { doc, editor } = frameTextarea()
        expect(isTextInput(editor)).toBe(true)
        expect(isTextArea(editor)).toBe(true)
        expect(isHTMLElement(editor)).toBe(true)
        expect(editor instanceof HTMLTextAreaElement).toBe(false)
        expect(doc).not.toBe(document)
    })

    test("applyToElem swaps an iframe input's type for the callback", () => {
        const frame = document.createElement("iframe")
        document.body.append(frame)
        const input = frame.contentDocument.createElement("input")
        input.type = "email"
        const seen: string[] = []
        applyToElem(input, e => {
            seen.push((e as HTMLInputElement).type)
            return true
        })
        expect(seen).toEqual(["text"])
        expect(input.type).toBe("email")
    })

    test("x edits a textarea from an iframe document", () => {
        const { doc, editor } = frameTextarea()
        installExecCommand(doc)
        editor.focus()
        editor.setSelectionRange(0, 0)
        expect(delete_under_caret(editor)).toBe(true)
        expect(editor.value).toBe("lpha")
        expect(doc.execCommand).toHaveBeenCalledWith("insertText", false, "")
    })
})
