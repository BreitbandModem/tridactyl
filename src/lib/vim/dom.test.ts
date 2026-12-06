import {
    blockCaret,
    blockCaretAt,
    deleteRichSelection,
    dispatchSyntheticBeforeInput,
    dispatchSyntheticKey,
    editorText,
    globalOffset,
} from "@src/lib/vim/dom"

function editor(markup: string): HTMLElement {
    document.body.innerHTML = `<div contenteditable="true" id="editor">${markup}</div>`
    return document.getElementById("editor")
}

function caretAt(node: Node, offset: number) {
    const range = document.createRange()
    range.setStart(node, offset)
    range.collapse(true)
    const selection = document.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
}

afterEach(() => {
    document.getSelection()?.removeAllRanges()
    document.body.innerHTML = ""
})

describe("blockCaret", () => {
    test("reads a caret inside a text node", () => {
        const e = editor("<p>alpha beta</p><p>gamma</p>")
        const p1 = e.querySelector("p")
        caretAt(p1.firstChild, 3)
        const model = blockCaret(e)
        expect(model?.block).toBe(p1)
        expect(model?.text).toBe("alpha beta")
        expect(model?.textOffset).toBe(3)
    })

    test("reads through inline formatting and hard breaks", () => {
        let e = editor("<p>ab<strong>cd</strong>ef</p>")
        caretAt(e.querySelector("strong").firstChild, 1)
        expect(blockCaret(e)?.text).toBe("abcdef")
        expect(blockCaret(e)?.textOffset).toBe(3)

        e = editor("<p>a<br>b</p>")
        caretAt(e.querySelector("p").lastChild, 0)
        expect(blockCaret(e)?.text).toBe("a\nb")
        expect(blockCaret(e)?.textOffset).toBe(2)
    })

    test("maps a host-anchored selection onto the adjacent block", () => {
        const e = editor("<p>alpha beta</p><p>gamma</p>")
        const [p1, p2] = e.querySelectorAll("p")

        caretAt(e, 0)
        expect(blockCaret(e)?.block).toBe(p1)
        expect(blockCaret(e)?.textOffset).toBe(0)

        caretAt(e, 1)
        expect(blockCaret(e)?.block).toBe(p2)
        expect(blockCaret(e)?.textOffset).toBe(0)

        caretAt(e, 2)
        expect(blockCaret(e)?.block).toBe(p2)
        expect(blockCaret(e)?.textOffset).toBe(5)
    })

    test("declines a caret outside the editor", () => {
        const e = editor("<p>alpha</p>")
        document.body.insertAdjacentHTML("beforeend", "<p id='outside'>out</p>")
        caretAt(document.getElementById("outside").firstChild, 0)
        expect(blockCaret(e)).toBeNull()
    })
})

describe("blockCaretAt", () => {
    test("reads an arbitrary DOM point, such as a range start", () => {
        const e = editor("<p>alpha</p><p>gamma</p>")
        const [p1, p2] = e.querySelectorAll("p")

        const start = blockCaretAt(e, p1.firstChild, 2)
        expect(start?.block).toBe(p1)
        expect(start?.textOffset).toBe(2)

        const end = blockCaretAt(e, p2.firstChild, 3)
        expect(end?.block).toBe(p2)
        expect(end?.textOffset).toBe(3)

        expect(blockCaretAt(e, document.body, 0)).toBeNull()
    })
})

describe("editorText and globalOffset", () => {
    test("joins block texts with newlines and records their starts", () => {
        const e = editor("<p>alpha beta</p><p>gamma</p>")
        const global = editorText(e)
        expect(global.text).toBe("alpha beta\ngamma\n")
        expect(global.blockStarts).toEqual([0, 11])
    })

    test("maps DOM points and host offsets into the whole text", () => {
        const e = editor("<p>alpha beta</p><p>gamma</p>")
        const global = editorText(e)
        const p2 = e.querySelectorAll("p")[1]
        expect(globalOffset(e, global, p2.firstChild, 2)).toBe(13)
        expect(globalOffset(e, global, e, 1)).toBe(11)
        expect(globalOffset(e, global, document.body, 0)).toBeNull()
    })
})

describe("beforeinput delegation", () => {
    test("dispatchSyntheticBeforeInput reports a canceling handler", () => {
        if (typeof InputEvent === "undefined") return
        const e = editor("<p>alpha</p>")
        let inputType: string | undefined
        e.addEventListener("beforeinput", (event: InputEvent) => {
            inputType = event.inputType
            event.preventDefault()
        })
        expect(dispatchSyntheticBeforeInput(e)).toBe(true)
        expect(inputType).toBe("deleteContentBackward")
    })

    test("deleteRichSelection delegates to a beforeinput-only page", async () => {
        if (typeof InputEvent === "undefined") return
        const e = editor("<p>alpha</p>")
        caretAt(e.querySelector("p").firstChild, 1)
        e.addEventListener("beforeinput", event => {
            event.preventDefault()
            e.innerHTML = "<p>lpha</p>"
        })
        const native = jest.fn(() => true)
        await expect(deleteRichSelection(e, native)).resolves.toBe(true)
        expect(native).not.toHaveBeenCalled()
    })
})


describe("dispatchSyntheticKey", () => {
    test("sends a paired, fully-shaped key event", () => {
        const e = editor("<p>alpha</p>")
        const events: KeyboardEvent[] = []
        for (const type of ["keydown", "keyup"])
            e.addEventListener(type, event => {
                events.push(event as KeyboardEvent)
                event.preventDefault()
            })
        expect(dispatchSyntheticKey(e, "ArrowDown")).toBe(true)
        expect(events.map(event => event.type)).toEqual(["keydown", "keyup"])
        const [down, up] = events
        for (const event of [down, up]) {
            expect(event.key).toBe("ArrowDown")
            expect(event.code).toBe("ArrowDown")
            expect(event.keyCode).toBe(40)
            expect(event.which).toBe(40)
            expect(event.view).toBe(window)
            expect(event.bubbles).toBe(true)
            expect(event.cancelable).toBe(true)
        }
    })

    test("pairs modifier keydowns with the main key", () => {
        const e = editor("<p>alpha</p>")
        const events: KeyboardEvent[] = []
        for (const type of ["keydown", "keyup"])
            e.addEventListener(type, event => {
                events.push(event as KeyboardEvent)
                event.preventDefault()
            })
        dispatchSyntheticKey(e, {
            key: "ArrowRight",
            ctrlKey: true,
            shiftKey: true,
        })
        expect(events.map(event => `${event.type}:${event.key}`)).toEqual([
            "keydown:Control",
            "keydown:Shift",
            "keydown:ArrowRight",
            "keyup:ArrowRight",
            "keyup:Shift",
            "keyup:Control",
        ])
        expect(events[2].ctrlKey).toBe(true)
        expect(events[2].shiftKey).toBe(true)
    })

    test("prints keypress only for plain printable keys", () => {
        const e = editor("<p>alpha</p>")
        const types: string[] = []
        for (const type of ["keydown", "keypress", "keyup"])
            e.addEventListener(type, event => {
                types.push(event.type)
                event.preventDefault()
            })
        dispatchSyntheticKey(e, "z")
        expect(types).toEqual(["keydown", "keypress", "keyup"])
        types.length = 0
        dispatchSyntheticKey(e, { key: "z", ctrlKey: true })
        expect(types).toEqual(["keydown", "keydown", "keyup", "keyup"])
        expect(types).not.toContain("keypress")
        types.length = 0
        dispatchSyntheticKey(e, "Backspace")
        expect(types).toEqual(["keydown", "keyup"])
    })

    test("can send a single event type for keyfeed --type", () => {
        const e = editor("<p>alpha</p>")
        const types: string[] = []
        e.addEventListener("keydown", event => types.push(event.type))
        e.addEventListener("keyup", event => types.push(event.type))
        dispatchSyntheticKey(e, { key: "ArrowDown", kind: "keydown" })
        expect(types).toEqual(["keydown"])
    })
})
