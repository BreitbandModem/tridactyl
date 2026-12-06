/** Site policies for the opt-in Vim editor layer.
 *
 * All knowledge about a particular site lives here: how to recognise its
 * editing surface, how its editing units are laid out, which semantic
 * operations can only be expressed as native keys, and the small number of
 * structural edits that need the page's own handlers. Commands and the
 * router stay site-agnostic; a policy is consulted only after the generic
 * DOM path has declined.
 *
 * The Docs key recipe is adapted from Vim-For-Docs
 * (Greenstorm5417/Vim-For-Docs, Apache-2.0), whose accessibility surface
 * and event shape are the reference implementation. The dispatcher itself
 * lives in `dom.ts` and stays site-neutral.
 */

import {
    BlockCaretModel,
    BlockPoint,
    SyntheticKey,
    blockBoundary,
    blockIsEmpty,
    blockPointToDom,
    buildBlockText,
    caretBlock,
    deleteRichSelection,
    dispatchSyntheticInsert,
    dispatchSyntheticKey,
} from "@src/lib/vim/dom"

/** A Vim operation that may fall back to native keys on a key-only site. */
export type SemanticKey =
    | "forward_char"
    | "backward_char"
    | "next_line"
    | "previous_line"
    | "forward_word"
    | "backward_word"
    | "line_start"
    | "line_first_nonblank"
    | "line_end"
    | "document_start"
    | "document_end"
    | "previous_paragraph"
    | "next_paragraph"
    | "half_page_up"
    | "half_page_down"
    | "delete_char"
    | "delete_backward_char"
    | "delete_to_line_end"
    | "open_below"
    | "open_above"
    | "undo"
    | "redo"

export interface SitePolicy {
    id: string
    /** The DOM model is unusable here; native keys are the only channel. */
    keyOnly?: boolean
    /** The line delete needs the page's own block-removal key after a clear. */
    deleteLine?: boolean
    /** Overrides of the generic semantic-to-key table. */
    keys?: Partial<Record<SemanticKey, SyntheticKey | SyntheticKey[]>>
    /** Operations that should use keys even when the windowed DOM model
     * could answer them, because the page's own caret knows the whole doc. */
    preferKeys?: SemanticKey[]
    /** Pure predicate on the resolved target element. */
    match(elem: HTMLElement): boolean
    /** Ordered editing units for multi-root editors (Notion). */
    units?(elem: HTMLElement): HTMLElement[] | null
}

const genericKeys: Record<SemanticKey, SyntheticKey[]> = {
    forward_char: [{ key: "ArrowRight" }],
    backward_char: [{ key: "ArrowLeft" }],
    next_line: [{ key: "ArrowDown" }],
    previous_line: [{ key: "ArrowUp" }],
    forward_word: [{ key: "ArrowRight", ctrlKey: true }],
    backward_word: [{ key: "ArrowLeft", ctrlKey: true }],
    line_start: [{ key: "Home" }],
    line_first_nonblank: [{ key: "Home" }],
    line_end: [{ key: "End" }],
    document_start: [{ key: "Home", ctrlKey: true }],
    document_end: [{ key: "End", ctrlKey: true }],
    previous_paragraph: [{ key: "ArrowUp", ctrlKey: true }],
    next_paragraph: [{ key: "ArrowDown", ctrlKey: true }],
    half_page_up: [{ key: "PageUp" }],
    half_page_down: [{ key: "PageDown" }],
    delete_char: [{ key: "Delete" }],
    delete_backward_char: [{ key: "Backspace" }],
    delete_to_line_end: [{ key: "End", shiftKey: true }, { key: "Backspace" }],
    open_below: [{ key: "End" }, { key: "Enter" }],
    open_above: [{ key: "Home" }, { key: "Enter" }],
    undo: [{ key: "z", ctrlKey: true }],
    redo: [{ key: "y", ctrlKey: true }],
}

function selectionElement(e: HTMLElement): HTMLElement | null {
    const selection = e.ownerDocument.getSelection()
    const node = selection?.focusNode || selection?.anchorNode
    if (!node || node.ownerDocument !== e.ownerDocument) return null
    return node.nodeType === Node.ELEMENT_NODE
        ? node as HTMLElement
        : node.parentElement
}

function editingLeaf(unit: HTMLElement): HTMLElement {
    return unit.querySelector<HTMLElement>(
        '[data-content-editable-leaf="true"]',
    ) || unit.querySelector<HTMLElement>('[contenteditable="true"]') || unit
}

function notionBlock(elem: HTMLElement): HTMLElement | null {
    const element = selectionElement(elem) || elem
    return element.closest<HTMLElement>("[data-block-id]")
}

function notionUnits(elem: HTMLElement): HTMLElement[] | null {
    const doc = elem.ownerDocument
    const blocks = Array.from(doc.querySelectorAll<HTMLElement>("[data-block-id]"))
        .filter(block => !!block.querySelector('[contenteditable="true"]'))
    return blocks.length ? blocks : null
}

function currentUnit(e: HTMLElement, units: HTMLElement[]): HTMLElement | null {
    const fromSelection = (selectionElement(e) || e)
        .closest<HTMLElement>("[data-block-id]")
    if (fromSelection) {
        const found = units.find(unit =>
            unit === fromSelection || unit.contains(fromSelection) ||
            fromSelection.contains(unit))
        if (found) return found
    }
    return null
}

const docs: SitePolicy = {
    id: "docs",
    match(elem) {
        try {
            return !!elem.ownerDocument.defaultView?.frameElement
                ?.classList.contains("docs-texteventtarget-iframe")
        } catch (_) {
            return false
        }
    },
    keyOnly: true,
    // The accessibility mirror is windowed around the caret: only the
    // page's own Ctrl+Home/End reaches the document's true edges.
    preferKeys: ["document_start", "document_end"],
    keys: {
        // Docs splits at the line start but leaves the caret in the pushed
        // down line; ArrowUp moves it into the new empty line above.
        open_above: [{ key: "Home" }, { key: "Enter" }, { key: "ArrowUp" }],
    },
}

const notion: SitePolicy = {
    id: "notion",
    // Notion keeps its own history; native execCommand never reaches it.
    keys: {
        undo: [{ key: "z", ctrlKey: true }],
        redo: [{ key: "z", ctrlKey: true, shiftKey: true }],
    },
    match(elem) {
        if (!elem.isContentEditable) return false
        return !!notionBlock(elem)
    },
    units: notionUnits,
    deleteLine: true,
}

export const sitePolicies: SitePolicy[] = [notion, docs]

/** The first policy matching the resolved target, or null. */
export function sitePolicy(e: HTMLElement | null | undefined): SitePolicy | null {
    if (!e) return null
    for (const policy of sitePolicies) {
        try {
            if (policy.match(e)) return policy
        } catch (_) {
            // A malformed page must never throw into the editor loop.
        }
    }
    return null
}

export function siteKeyOnly(e: HTMLElement | null | undefined): boolean {
    return !!sitePolicy(e)?.keyOnly
}

function policyKeys(e: HTMLElement, op: SemanticKey): SyntheticKey[] {
    const policy = sitePolicy(e)
    const override = policy?.keys?.[op]
    if (override) return Array.isArray(override) ? override : [override]
    return genericKeys[op] || []
}

/** Dispatch one semantic operation through the site's native-key table.
 * Returns whether at least one key was sent; pages remain free to ignore
 * synthetic events, which callers cannot detect without a readback. */
export function dispatchSiteKey(
    e: HTMLElement,
    op: SemanticKey,
    target?: HTMLElement,
): boolean {
    const keys = policyKeys(e, op)
    if (!keys.length) return false
    let dispatched = false
    for (const key of keys) {
        dispatchSyntheticKey(e, key, false, target)
        dispatched = true
    }
    return dispatched
}

/** True when the site wants this operation sent as keys before the DOM
 * path runs, and the keys were dispatched. */
export function dispatchPreferredSiteKey(
    e: HTMLElement,
    op: SemanticKey,
): boolean {
    return !!sitePolicy(e)?.preferKeys?.includes(op) && dispatchSiteKey(e, op)
}

/** Dispatch a multi-key semantic operation, yielding a page turn between
 * steps so the page can read the caret/selection each step produced. */
async function dispatchSiteSequence(
    e: HTMLElement,
    op: SemanticKey,
): Promise<boolean> {
    const keys = policyKeys(e, op)
    if (!keys.length) return false
    for (const key of keys) {
        dispatchSyntheticKey(e, key)
        await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
    return true
}

/** O/o on a key-only site: Home/End then Enter, so the page opens the
 * line at its own caret instead of the DOM split guessing where it is. */
export function siteOpenLine(
    e: HTMLElement,
    before: boolean,
): Promise<boolean> | null {
    if (!sitePolicy(e)?.keyOnly) return null
    return dispatchSiteSequence(e, before ? "open_above" : "open_below")
}

/** Replace the selected character on a key-only site: delete through the
 * page's own Backspace, then insert through its beforeinput channel. */
export function siteReplaceText(
    e: HTMLElement,
    text: string,
): Promise<boolean> | null {
    if (!sitePolicy(e)?.keyOnly) return null
    return (async () => {
        const deleted = await deleteRichSelection(e,
            () => e.ownerDocument.execCommand("delete"))
        if (!deleted) return false
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        return dispatchSyntheticInsert(e, text)
    })()
}

/** Map a Vim block motion to the semantic operation Docs-style targets
 * understand. Motions without a faithful key equivalent return null. */
export function semanticKeyForMotion(motion: string): SemanticKey | null {
    switch (motion) {
        case "line_start": return "line_start"
        case "line_first_nonblank": return "line_first_nonblank"
        case "line_end": return "line_end"
        case "word_end":
        case "big_word_end": return "forward_word"
        case "backward_word_end":
        case "backward_big_word_end": return "backward_word"
        case "previous_paragraph": return "previous_paragraph"
        case "next_paragraph": return "next_paragraph"
        case "half_page_up": return "half_page_up"
        case "half_page_down": return "half_page_down"
        case "document_start": return "document_start"
        case "document_end": return "document_end"
        default: return null
    }
}

function siteCaret(e: HTMLElement, point: BlockPoint): boolean {
    const [node, offset] = blockPointToDom(point.block, point.offset)
    if (!node || node.ownerDocument !== e.ownerDocument) return false
    const leaf = point.block.closest<HTMLElement>('[contenteditable="true"]')
        || point.block
    if (leaf !== e && typeof leaf.focus === "function") leaf.focus()
    const selection = e.ownerDocument.getSelection()
    selection.setBaseAndExtent(node, offset, node, offset)
    return true
}

/** Unit-walk targets for multi-root editors: paragraph and document
 * motions across the policy's units, clamped to the units the page has
 * rendered. Returns null when the generic block model should handle the
 * motion, or when there is nowhere further to go. */
export function siteMotionTarget(
    e: HTMLElement,
    model: BlockCaretModel,
    motion: string,
): BlockPoint | null {
    const units = sitePolicy(e)?.units?.(e)
    if (!units?.length) return null
    const current = currentUnit(e, units)
    if (!current) return null
    const index = units.indexOf(current)
    if (index < 0) return null
    switch (motion) {
        case "next_paragraph": {
            const next = units[index + 1]
            return next ? { block: editingLeaf(next), offset: 0 } : null
        }
        case "previous_paragraph": {
            if (model.textOffset > 0) return null
            const previous = units[index - 1]
            return previous ? { block: editingLeaf(previous), offset: 0 } : null
        }
        case "document_start": {
            if (index <= 0) return null
            return { block: editingLeaf(units[0]), offset: 0 }
        }
        case "document_end": {
            if (index >= units.length - 1) return null
            const last = editingLeaf(units[units.length - 1])
            return { block: last, offset: buildBlockText(last).text.length }
        }
        default:
            return null
    }
}

/** Move the selection onto a unit-walk target, focusing the neighbouring
 * editor so typing continues there. */
export function setSiteCaret(e: HTMLElement, point: BlockPoint): boolean {
    return siteCaret(e, point)
}

/** Cross a block boundary with the page's own key handler, which preserves
 * the column and moves focus. The dispatch target is the selection's
 * element, never `activeElement`: Notion can focus an overlay while the
 * caret is live in a block. */
export function dispatchSiteBoundaryKey(
    e: HTMLElement,
    direction: "forward" | "backward",
): boolean {
    if (!sitePolicy(e)?.units) return false
    const target = selectionElement(e)
    if (!target) return false
    return dispatchSiteKey(
        e,
        direction === "forward" ? "next_line" : "previous_line",
        target,
    )
}

/** dd on a block editor: clear the block through the page's own delete,
 * then one Backspace at the now-empty block's start so the page removes
 * the block itself. Returns null when the site has no such policy. */
export function siteDeleteLine(
    e: HTMLElement,
): Promise<boolean> | null {
    if (!sitePolicy(e)?.deleteLine) return null
    const block = caretBlock(e)
    if (!block) return Promise.resolve(false)
    return (async () => {
        const selection = e.ownerDocument.getSelection()
        if (!blockIsEmpty(block)) {
            selection.selectAllChildren(block)
            const deleted = await deleteRichSelection(e,
                () => e.ownerDocument.execCommand("delete"))
            if (!deleted) return false
            await new Promise<void>(resolve => setTimeout(resolve, 0))
        }
        const [node, offset] = blockBoundary(block, false)
        selection.setBaseAndExtent(node, offset, node, offset)
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        const consumed = dispatchSyntheticKey(e, "Backspace")
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        return consumed || !block.isConnected
    })()
}

/** Insert text through the site's write channel. Returns null when the
 * site has no special path and the caller should use its DOM edit. */
export function siteInsertText(
    e: HTMLElement,
    text: string,
): Promise<boolean> | null {
    const policy = sitePolicy(e)
    if (!policy?.keyOnly) return null
    return dispatchSyntheticInsert(e, text)
}

const historyMenuItems = {
    undo: "docs-icon-editors-ia-undo",
    redo: "docs-icon-editors-ia-redo",
}

function simulateMouseClick(element: HTMLElement) {
    const doc = element.ownerDocument
    for (const type of ["mouseover", "mousedown", "mouseup", "click"]) {
        const event = doc.createEvent("MouseEvents")
        event.initMouseEvent(
            type, true, true, doc.defaultView, 1, 0, 0, 0, 0,
            false, false, false, false, 0, null,
        )
        element.dispatchEvent(event)
    }
}

/** Undo/redo through Docs' own Edit menu, which updates its model; the
 * native execCommand path is history.ts's fallback. */
export function siteHistory(
    e: HTMLElement,
    operation: "undo" | "redo",
): boolean | null {
    const policy = sitePolicy(e)
    if (!policy) return null
    if (policy.id === "notion") return dispatchSiteKey(e, operation)
    if (policy.id !== "docs") return null
    const doc = e.ownerDocument.defaultView?.frameElement?.ownerDocument
        ?? e.ownerDocument
    const iconClass = historyMenuItems[operation]
    const findItem = (): HTMLElement | null => {
        for (const icon of Array.from(doc.querySelectorAll(`.docs-icon-img.${iconClass}`))) {
            const item = icon.closest<HTMLElement>(".goog-menuitem")
            if (item) return item
        }
        return null
    }
    let item = findItem()
    if (!item) {
        const editMenu = Array.from(doc.querySelectorAll<HTMLElement>(".menu-button"))
            .find(button => button.textContent?.trim() === "Edit")
        if (!editMenu) return false
        simulateMouseClick(editMenu)
        item = findItem()
    }
    if (!item) return false
    simulateMouseClick(item)
    return true
}
