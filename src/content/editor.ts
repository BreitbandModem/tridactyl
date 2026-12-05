import {
    messageOwnTab,
    addListener,
    attributeCaller,
} from "@src/lib/messaging"
import * as DOM from "@src/lib/dom"
import * as _EditorCmds from "@src/lib/editor"

/** The legacy `text.*` command router: target the last-used input, and
 * forward to the commandline frame when it has focus. Vim commands live
 * in the separate `vim.*` namespace. */
export const EditorCmds = new Proxy(_EditorCmds, {
    get(target, property) {
        if (!target[property]) return target[property]
        return (...args) => {
            if (
                (document.activeElement as any).src ===
                browser.runtime.getURL("static/commandline.html")
            ) {
                return messageOwnTab(
                    "commandline_frame",
                    "editor_function",
                    [property].concat(args),
                )
            }
            return _EditorCmds[property](DOM.getLastUsedInput(), ...args)
        }
    },
})

addListener("editorfn_content", attributeCaller(EditorCmds))
