import { readFileSync } from "fs"
import { join } from "path"
import { vimCommandMeta, vimCommands } from "./commands"
import {
    editorOperatorMaps,
    editorVisualLineMaps,
    editorVisualMaps,
} from "./modes"

function commandNames(source: string): string[] {
    return [...source.matchAll(/\bvim\.([A-Za-z0-9_]+)/g)]
        .map(match => match[1])
}

test("every Vim command used by the rc and mode maps exists", () => {
    const rc = readFileSync(
        join(__dirname, "../../../contrib/vim-edit.rc"),
        "utf8",
    )
    const maps = JSON.stringify([
        editorVisualMaps,
        editorVisualLineMaps,
        editorOperatorMaps,
    ])
    const commands = new Set([...commandNames(rc), ...commandNames(maps)])
    expect(commands.size).toBeGreaterThan(0)
    for (const command of commands)
        expect(typeof (vimCommands as Record<string, unknown>)[command])
            .toBe("function")
})

test("every command with metadata exists in the Vim surface", () => {
    for (const command of Object.keys(vimCommandMeta))
        expect(typeof (vimCommands as Record<string, unknown>)[command])
            .toBe("function")
})
