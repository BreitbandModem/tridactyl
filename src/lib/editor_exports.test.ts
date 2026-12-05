import { readFileSync } from "fs"
import { join } from "path"
import * as editor from "@src/lib/editor"
import {
    editorOperatorMaps,
    editorVisualLineMaps,
    editorVisualMaps,
} from "@src/lib/vim/modes"

function commandNames(source: string): string[] {
    return [...source.matchAll(/text\.([A-Za-z0-9_]+)/g)]
        .map(match => match[1])
}

test("every Vim command used by the rc and mode maps is re-exported", () => {
    const rc = readFileSync(join(__dirname, "../../contrib/vim-edit.rc"), "utf8")
    const maps = JSON.stringify([
        editorVisualMaps,
        editorVisualLineMaps,
        editorOperatorMaps,
    ])
    const commands = new Set([...commandNames(rc), ...commandNames(maps)])
    expect(commands.size).toBeGreaterThan(0)
    for (const command of commands)
        expect(typeof (editor as Record<string, unknown>)[command])
            .toBe("function")
})
