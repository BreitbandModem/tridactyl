import * as DOM from "@src/lib/dom"
import * as messaging from "@src/lib/messaging"
import { contentState } from "@src/content/state_content"
import { VimCmds } from "@src/content/vim"
import { vimCommands } from "@src/lib/vim/commands"
import { MinimalKey } from "@src/lib/keyseq"
import * as editormodes from "@src/parsers/editormodes"
import {
    cancelOperator,
    pendingOperator,
    startOperator,
} from "@src/lib/vim/operator"

const commands = VimCmds as any

let editor: HTMLTextAreaElement

beforeEach(() => {
    editor = document.createElement("textarea")
    document.body.append(editor)
    jest.spyOn(DOM, "getLastUsedInput").mockReturnValue(editor)
    jest.spyOn(messaging, "message").mockResolvedValue(undefined)
    contentState.mode = "input"
})
afterEach(() => {
    jest.restoreAllMocks()
    cancelOperator()
    editormodes.cancelChar()
    contentState.mode = "normal"
    document.body.innerHTML = ""
})

test("commands target the last used input", () => {
    const command = jest
        .spyOn(vimCommands, "delete_under_caret")
        .mockReturnValue(true)
    expect(commands.delete_under_caret()).toBe(true)
    expect(command).toHaveBeenCalledWith(editor)
    // A plain command does not change mode.
    expect(contentState.mode).toBe("input")
})

test("a command with enter metadata switches mode only on success", () => {
    const command = jest
        .spyOn(vimCommands, "visual_line_start")
        .mockReturnValue(true)
    commands.visual_line_start()
    expect(command).toHaveBeenCalledWith(editor)
    expect(contentState.mode).toBe("editorvisualline")

    command.mockReturnValue(null)
    contentState.mode = "input"
    commands.visual_line_start()
    expect(contentState.mode).toBe("input")
})

test("f/t/r arm the one-key capture", () => {
    jest.spyOn(vimCommands, "find").mockReturnValue(true)
    commands.find()
    expect(contentState.mode).toBe("editorchar")
    expect(editormodes.charParser([new MinimalKey("x")])).toMatchObject({
        exstr: "vim.char_apply 120",
        isMatch: true,
    })
})

test("an operator result selects the mode it leaves behind", () => {
    const command = jest
        .spyOn(vimCommands, "operator_apply")
        .mockReturnValue("c")
    contentState.mode = "editoroperator"
    expect(commands.operator_apply("w")).toBe("c")
    expect(contentState.mode).toBe("insert")

    command.mockReturnValue("d")
    contentState.mode = "editoroperator"
    commands.operator_apply("w")
    expect(contentState.mode).toBe("input")

    // A failed operator must not strand the user in operator-pending mode.
    command.mockReturnValue(null)
    contentState.mode = "editoroperator"
    commands.operator_apply("w")
    expect(contentState.mode).toBe("input")
})

test("a linewise operator yank fills the unnamed register", () => {
    jest.spyOn(vimCommands, "operator_apply").mockReturnValue({
        operator: "y",
        text: "two\n",
        linewise: true,
    })
    const put = jest.spyOn(vimCommands, "put_after").mockReturnValue(true)
    contentState.mode = "editoroperator"
    commands.operator_apply("line")
    expect(contentState.mode).toBe("input")

    // The register arguments override anything passed with the command.
    commands.put_after("ignored", false)
    expect(put).toHaveBeenCalledWith(editor, "two\n", true)
})

test("a charwise yank fills the unnamed register", () => {
    jest.spyOn(vimCommands, "yank_to_line_end").mockReturnValue("abc")
    const put = jest.spyOn(vimCommands, "put_before").mockReturnValue(true)
    commands.yank_to_line_end()
    commands.put_before()
    expect(put).toHaveBeenCalledWith(editor, "abc", false)
})

test("a failed yank still applies its exit mode", () => {
    jest.spyOn(vimCommands, "visual_yank").mockReturnValue(null)
    contentState.mode = "editorvisual"
    commands.visual_yank()
    expect(contentState.mode).toBe("input")
})

test("leaving operator-pending cancels the operator", () => {
    contentState.mode = "editoroperator"
    startOperator(editor, "d")
    expect(pendingOperator(editor)).toBe("d")
    contentState.mode = "input"
    expect(pendingOperator(editor)).toBeNull()
})

test("operator-pending hands over to the character capture", () => {
    contentState.mode = "editoroperator"
    startOperator(editor, "d")
    contentState.mode = "editorchar"
    expect(pendingOperator(editor)).toBe("d")
    contentState.mode = "input"
    expect(pendingOperator(editor)).toBeNull()
})
