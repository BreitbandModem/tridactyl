import {
    change_line,
    delete_line,
    delete_to_line_end,
    delete_under_caret,
} from "@src/lib/vim/edit"
import {
    caretAt,
    installContentEditable,
    installExecCommand,
    installSelectionModify,
    removeContentEditable,
    removeExecCommand,
    removeSelectionModify,
    rich,
    textarea,
} from "@src/lib/vim/test_helpers"

let execCommand: jest.Mock

beforeEach(() => {
    execCommand = installExecCommand()
    installContentEditable()
    installSelectionModify()
})
afterEach(() => {
    removeExecCommand()
    removeContentEditable()
    removeSelectionModify()
    document.body.innerHTML = ""
})

describe("delete_under_caret", () => {
    test("deletes the character after the caret", () => {
        const editor = textarea("alpha")
        expect(delete_under_caret(editor)).toBe(true)
        expect(editor.value).toBe("lpha")
        expect(execCommand).toHaveBeenCalledWith("insertText", false, "")
    })

    test("deletes the last character and declines at the line end", () => {
        const editor = textarea("alpha", 4)
        expect(delete_under_caret(editor)).toBe(true)
        expect(editor.value).toBe("alph")

        const atEnd = textarea("alpha", 5)
        expect(delete_under_caret(atEnd)).toBe(false)
        expect(atEnd.value).toBe("alpha")
    })

    test("declines an empty editor", () => {
        const editor = textarea("")
        expect(delete_under_caret(editor)).toBe(false)
        expect(editor.value).toBe("")
    })

    test("uses the type-swap workaround for email inputs", () => {
        const input = document.createElement("input")
        input.type = "email"
        input.value = "abc"
        document.body.append(input)
        input.focus()
        expect(delete_under_caret(input)).toBe(true)
        expect(input.value).toBe("bc")
        expect(input.type).toBe("email")
    })
})

describe("delete_to_line_end", () => {
    test("deletes to the line end, not the buffer end", () => {
        const editor = textarea("one\ntwo", 1)
        expect(delete_to_line_end(editor)).toBe(true)
        expect(editor.value).toBe("o\ntwo")

        const second = textarea("one\ntwo", 5)
        expect(delete_to_line_end(second)).toBe(true)
        expect(second.value).toBe("one\nt")
    })

    test("declines with the caret already at the line end", () => {
        const editor = textarea("one\ntwo", 3)
        expect(delete_to_line_end(editor)).toBe(false)
        expect(editor.value).toBe("one\ntwo")
    })

    test("restores the type of a non-text input", () => {
        const input = document.createElement("input")
        input.type = "number"
        input.value = "123"
        document.body.append(input)
        input.focus()
        expect(delete_to_line_end(input)).toBe(true)
        expect(input.value).toBe("")
        expect(input.type).toBe("number")
    })
})

describe("delete_line", () => {
    test("deletes a middle line including its newline", () => {
        const editor = textarea("one\ntwo\nthree", 5)
        expect(delete_line(editor)).toBe(true)
        expect(editor.value).toBe("one\nthree")
    })

    test("deletes the last line and the preceding newline", () => {
        const editor = textarea("one\ntwo", 5)
        expect(delete_line(editor)).toBe(true)
        expect(editor.value).toBe("one")
    })

    test("empties a single-line textarea", () => {
        const editor = textarea("one", 1)
        expect(delete_line(editor)).toBe(true)
        expect(editor.value).toBe("")
    })

    test("declines an input, which has no lines", () => {
        const input = document.createElement("input")
        input.value = "one"
        document.body.append(input)
        expect(delete_line(input)).toBe(false)
        expect(input.value).toBe("one")
    })
})

describe("change_line", () => {
    test("empties the line but keeps its newline", () => {
        const editor = textarea("one\ntwo", 5)
        expect(change_line(editor)).toBe(true)
        expect(editor.value).toBe("one\n")
    })

    test("keeps an already empty line and places the caret", () => {
        const editor = textarea("one\n", 4)
        expect(change_line(editor)).toBe(true)
        expect(editor.value).toBe("one\n")
        expect(editor.selectionStart).toBe(4)
        expect(execCommand).not.toHaveBeenCalled()
    })
})

describe("rich editors", () => {
    test("x deletes one character in a contenteditable", async () => {
        const editor = rich("<p>alpha</p>")
        caretAt(editor.querySelector("p").firstChild, 0)
        await expect(delete_under_caret(editor)).resolves.toBe(true)
        expect(editor.textContent).toBe("lpha")
    })

    test("D deletes the block's line end, not the next block", async () => {
        const editor = rich("<p>alpha beta</p><p>gamma</p>")
        caretAt(editor.querySelector("p").firstChild, 2)
        await expect(delete_to_line_end(editor)).resolves.toBe(true)
        expect(editor.textContent).toBe("algamma")
    })

    test("cc empties the block but keeps it in place", () => {
        const editor = rich("<p>one</p><p>two</p>")
        const second = editor.querySelectorAll("p")[1]
        caretAt(second.firstChild, 1)
        expect(change_line(editor)).toBe(true)
        expect(second.textContent).toBe("")
        expect(editor.textContent).toBe("one")
    })
})
