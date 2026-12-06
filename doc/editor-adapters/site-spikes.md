# Site spikes: Notion paragraphs + Docs keypress fallback

Protocol for the two half-day spikes required by "Near-term direction (2026-12-06)" in `doc/editor-adapter-framework-plan.md`. Nothing gets built before these facts exist. Record results in the style of the review doc's §10: short, factual, dated — each fact here feeds one implementation decision.

**Stop conditions**

- Docs: if synthetic keys dispatched into the hidden iframe (page realm first!) do not move the caret, the keypress fallback dies for Docs. Report; do not build.
- Notion: if neither synthetic ArrowDown nor programmatic block focus crosses blocks, cross-block motion dies. Report; do not build.

**Environment to record:** date, Firefox version, OS, add-on build (only needed for the smoke tests), and for Notion/Docs: "current as of <date>" — both sites change their DOM.

**Destructive steps run on throwaway surfaces.** Create a scratch Google Doc and a scratch Notion page. Several steps below delete or merge text.

Order: §1 Notion by real keyboard (10 min) → §2 Docs console (25 min) → §3 Notion console (10 min) → §4 optional `:js` rehearsal → §5 smoke tests with the add-on → §6 results template.

---

## 0. Findings so far (partial, 2026-12-06)

- **Docs has two editing modes.** With the accessibility setting enabled
  (the one Vim-For-Docs also requires), the hidden editable inside
  `.docs-texteventtarget-iframe` contains a real text mirror: the add-on's
  existing motions work (`h l j k $` confirmed; the per-frame router does
  the work — the top frame's `document.activeElement` while editing is the
  iframe element itself). `x` does not work (delete effector on the
  mirror — open). With accessibility off (default canvas mode) the DOM
  carries no text; the toggle test (§5) should show motions declining.
- **The synthetic-key channel works** (page realm, §2): motions moved the
  caret, Shift+End selected, Backspace/Enter/Ctrl+Z acted — noted as
  "hard to follow, I think it worked". The `.kix-cursor-caret` rect is a
  0×0 dead probe (canvas caret); verify by effect (typed marker,
  selection+delete), not geometry.
- **Content-script dispatch reaches the page event constructor.** The §4
  `:js` rehearsal failed only at the strict-mode `keyCode` assignment
  (`TypeError: setting getter-only property "keyCode"` — plain assignment
  cannot shadow the getter-only prototype property); `new
  w.KeyboardEvent(...)` with `view: w` and `dispatchEvent` all succeeded
  before that line. Retry without the patch (§4).
- **Notion boundary mechanics confirmed:** synthetic ArrowDown crosses
  blocks; native boundary moves preserve the column; Backspace at a
  non-empty block start merges, at an empty block start deletes the
  block; Enter at end opens a new block; Ctrl+A is block-scoped; caret
  writes inside a block stick.
- **Notion DOM shape:** editing leaf
  `div[data-content-editable-leaf="true"]` inside
  `div[data-block-id].notion-selectable`, wrapped in
  `[data-virtual-item-slot]` / `data-index` layers — the block list is
  **virtualized**; only rendered blocks exist in the DOM.
- **Console testing steals block focus on Notion** — use the delayed
  `:js` retries in §3d.
- **Two-mode split confirmed (Docs):** with accessibility **off**, all
  add-on motions decline — the key fallback is the only channel in
  default (canvas) mode.
- **Docs a11y: the whole delete family fails** (`x`/`X`/`D`/`dd`) while
  motions work. The mirror is a plain
  `div[contenteditable=true][role=textbox] > p > span` DOM — ordinary
  structure, so the failure is in the deletion *effector*, not the model
  reads. Diagnosis: §2d.
- **Notion focus writes:** programmatic `.focus()` on the next block
  reported `focus stuck: false`, but caret writes within the focused
  block stick (`write stuck: true`). The focus observation is ambiguous —
  React may have moved focus to a re-rendered twin node; the block-id
  check in §3d settles it.
- **`:js` snippets must be IIFE-wrapped:** Tridactyl's `:js` evaluates in
  a persistent global lexical environment — a second run with the same
  top-level `const` fails at parse time (`SyntaxError: redeclaration of
  non-configurable global property d`). All snippets in this file are
  IIFE-wrapped now.
- **§2d results (Docs a11y delete diagnosis):** selection writes stick
  (`selection kept: true, range 9 to 10`); the synthetic Backspace is
  **not consumed** and deletes nothing; a synthetic `beforeinput` is
  likewise not consumed and does nothing. Combined with the code:
  `deleteRichSelection` (`vim/dom.ts:585`) falls through exactly those
  steps to its final `execCommand("insertText", "")` — so the add-on's
  delete failure on the mirror is **at the execCommand stage** (or an
  earlier exception — watch the console while pressing `x`). The §2c "I
  think it worked" is now doubted: what moved there was the
  Home/End/Shift+End selections; the Backspace probably never deleted.
- **The Docs keypress channel is unproven, and possibly unnecessary.**
  The §2b/§2c spike ran in a11y mode, and §2d shows synthetic Backspace
  is ignored there. Nobody has re-tested the channel in default (canvas)
  mode. Vim-For-Docs requiring the accessibility setting suggests the
  a11y mirror is *the* standard integration surface — see the plan doc's
  Docs section for the consequences.
- **The immediate `:js` rehearsal was confounded:** the dispatch fires
  while the commandline still holds window focus, so "nothing happened"
  proves nothing yet — use the delayed variant in §4. The second variant
  failed differently: `ev.wrappedJSObject` is **undefined** on events
  constructed via the page realm's constructor from the content script —
  the Xray waiver route is not available as assumed (gdocs-vim's
  `driver.js` exists for a reason). The realm question now matters only
  if default-mode Docs is pursued; Notion's boundary arrows ride the
  production-proven `dispatchSyntheticKey` pattern instead (§3e).
- **Notion focus retry printed "no next block"** — either it ran on the
  wrong tab (a Docs iframe was pasted under "Notion" earlier; on Docs,
  `[data-block-id]` matches nothing), the focused block was the last
  one, or the click missed the 4-second window. The instrumented §3d
  variant logs the block count, focused id and index, making the
  failure mode visible. Click a **middle** block.
- **Round 4 (same day):** §2e's first run hit `f is null` — wrong tab
  (the snippet is hardened to report it; run on an open Doc). §3e's first
  variant did **not** move the caret, but it omitted `view`/`composed`
  from the proven 3a construction — confounded; the parity variant
  decides. §3d's instrumented run exposed a probe-design bug with a real
  design lesson: `document.activeElement` on Notion can be a
  **`.whenContentEditable` element with no `[data-block-id]` ancestor
  while the caret is live in a block** (selection anchored at text@84).
  Consequence: `units()` must resolve the current unit from the
  **selection anchor**, never from `activeElement` — this retroactively
  explains the original `focused index: -1`. The Vim-For-Docs
  delete-behaviour check is declined by the user; it only becomes
  relevant if §2e shows the execCommand edit reverting.
- **Round 5 (same day) — the write channel is cracked, from prior art.**
  §2e on the right tab: `execCommand returned: true`, the mirror changed
  ("Test" → "Tes"), **the visible doc never changed** — Docs' model never
  learns programmatic DOM edits. That closed the DOM-write route but
  seemed to strand edits entirely — until reading Vim-For-Docs
  (`Greenstorm5417/Vim-For-Docs`, Apache-2.0, the extension the user
  tests with; `src/executor.js`), which requires the same a11y settings
  and has a **complete, working write channel**:
  - **Deletes: synthetic key events with `keyCode`/`which` patched**
    (init dict plus `Object.defineProperties` in a try/catch), dispatched
    to `contentDocument.activeElement || contentDocument.body`, **after
    `focusEditor()`** (iframe window + contenteditable focused), with
    pre-dispatched modifier keydowns for combos, and a
    `waitForDocsResponse()` confirmation (selectionchange + MutationObserver
    quiet period, `requireResponse` fails the command when nothing
    changed).
  - **Inserts: a synthetic `beforeinput` with
    `inputType: "insertReplacementText"`, `data`, and a real
    `DataTransfer`** holding `text/plain`, dispatched after `target.focus()`
    and a wait for Docs' async accessibility-selection settling.
    `execCommand("insertText")` is only a construction-failure fallback —
    consistent with §2e proving it does not sync.
  - **Undo/redo and clipboard: menu clicks** (Edit-menu items found by
    icon class), with `execCommand` only as last resort.
  - **The mirror is windowed:** "Native document selections make Docs
    materialize the selected text, including paragraphs outside its
    usual accessibility window" — whole-document reads (search, `gg`/`G`
    targets) require the select-all materialization trick or must
    decline; caret-local reads are fine.
  - **Event construction is plain** `new KeyboardEvent(...)` in the
    extension's own isolated world — no page-realm constructor gymnastics,
    no waivers. The whole §4 realm saga was over-thought; Firefox ships
    this extension working.
  - Composite failure theory for the add-on: its `dispatchSyntheticKey`
    sends keydown **without `keyCode`/`which` and without focus
    discipline** — Docs' editing pipeline ignores it, `deleteRichSelection`
    falls through to the never-syncing `execCommand`. Both defects are
    small fixes, verified by §2f below.
- **Round 6 (same day) — spike complete.** §2f: the delayed,
  `keyCode`-patched, focused Backspace **deleted the character** —
  Docs' delete channel confirmed, and the add-on's delete-family
  failure is fully explained (event shape + focus). §3e v3: the
  selection-anchored ArrowDown with the full event shape **moved the
  caret to the next block** — Notion's boundary mechanism is keys,
  with the target resolved from the selection anchor. Every open
  mechanism question is answered; see §7 for the final verdicts and
  the implementation order.

---

## 1. Notion, part A — native semantics by real keyboard (no code)

On a scratch page with several paragraph blocks and at least one two-line block. Focus a middle block's text, caret mid-line, and observe:

| # | Action | Record | Feeds |
| --- | --- | --- | --- |
| A1 | `ArrowDown` at the **last line** of a block | Caret moves to next block? Same column or line start? | boundary-move mechanism; column preservation |
| A2 | `ArrowUp` at the first line | Same questions, previous block | ditto |
| A3 | Click on a block's middle (not the text) | Where does the caret land: start, end, click point? | focus-write expectations |
| A4 | `Backspace` at the **start of a non-empty block** | Merges with previous block? (expected) | `dd` implementation: merge semantics |
| A5 | `Backspace` at the start of an **empty** block | Block deleted? (expected) | `dd`: clear + Backspace plan |
| A6 | `Enter` at the end of a block | New block below, caret in it? (expected) | `o`; confirms Enter-dispatch target |
| A7 | `Ctrl/Cmd+A` once inside a block | Selects the block's text, or more? | whether select-all is block-scoped |
| A8 | Which element is focused while typing: `F12 → inspect` the caret's block | Is the focused element a `div[contenteditable]`? Does it or an ancestor carry `data-block-id`? Copy the outerHTML skeleton (2–3 levels) | `sites.ts` `units()` selectors |

## 2. Docs — synthetic keys into the hidden iframe (web console, F12)

Open the scratch doc, **click into the text first** (the texteventtarget iframe must hold focus), then open the web console (F12) and paste each block separately.

### 2a. Target and realm check

```js
;(() => {
    const iframe = document.querySelector(".docs-texteventtarget-iframe")
    if (!iframe)
        return console.log(
            "MISSING: .docs-texteventtarget-iframe not found — dump document.querySelectorAll('iframe').length and their classes",
        )
    const d = iframe.contentDocument
    if (!d) return console.log("X-ORIGIN: contentDocument inaccessible")
    const t =
        d.activeElement && d.activeElement !== d.body ? d.activeElement : d.body
    console.log("target:", t.tagName, t.getAttribute("contenteditable"))
    const caret = document.querySelector(".kix-cursor-caret")
    console.log(
        "caret element:",
        caret
            ? JSON.stringify(caret.getBoundingClientRect())
            : "MISSING: .kix-cursor-caret — note what the caret element is called now",
    )
})()
```

If the selectors miss, record what today's DOM uses instead (inspect the iframe element and the blinking caret element). The spike adapts; the mechanism does not.

note: target: DIV true caret element: {"x":0,"y":0,"width":0,"height":0,"top":0,"right":0,"bottom":0,"left":0}

### 2b. Motions (paste whole block; watch the caret move between logs)

```js
;(async () => {
    const iframe = document.querySelector(".docs-texteventtarget-iframe")
    const w = iframe.contentWindow,
        d = iframe.contentDocument
    const t =
        d.activeElement && d.activeElement !== d.body ? d.activeElement : d.body
    const rect = () => {
        const c = document.querySelector(".kix-cursor-caret")
        return c ? c.getBoundingClientRect().toJSON() : "no caret el"
    }
    const press = (key, code, kc, mods = {}) => {
        const init = {
            key,
            code,
            bubbles: true,
            cancelable: true,
            composed: true,
            view: w,
            ctrlKey: !!mods.ctrl,
            shiftKey: !!mods.shift,
            altKey: !!mods.alt,
            metaKey: !!mods.meta,
        }
        for (const type of ["keydown", "keyup"]) {
            const ev = new KeyboardEvent(type, init)
            Object.defineProperty(ev, "keyCode", { get: () => kc })
            Object.defineProperty(ev, "which", { get: () => kc })
            t.dispatchEvent(ev)
        }
    }
    const sleep = ms => new Promise(r => setTimeout(r, ms))
    const step = async (label, ...args) => {
        console.log("before", label, rect())
        await sleep(150)
        press(...args)
        await sleep(300)
        console.log("after ", label, rect())
    }
    await step("ArrowRight", "ArrowRight", "ArrowRight", 39)
    await step("ArrowLeft", "ArrowLeft", "ArrowLeft", 37)
    await step("ArrowDown", "ArrowDown", "ArrowDown", 40)
    await step("ArrowUp", "ArrowUp", "ArrowUp", 38)
    await step("Home", "Home", "Home", 36)
    await step("End", "End", "End", 35)
    await step("Ctrl+ArrowRight", "ArrowRight", "ArrowRight", 39, {
        ctrl: true,
    })
    await step("Ctrl+Home", "Home", "Home", 36, { ctrl: true })
    await step("Ctrl+End", "End", "End", 35, { ctrl: true })
    console.log("DONE — record which steps moved the caret")
})()
```

The page console runs in the page realm, so this is the _best case_ for the channel. If even this does nothing, the fallback dies: report.

Note: caret moved but the position is not recorded. E.g. after Ctrl+ArrowRight Object { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 }

### 2c. Destructive chain (scratch doc; caret mid-line in a sentence)

```js
;(async () => {
    const iframe = document.querySelector(".docs-texteventtarget-iframe")
    const w = iframe.contentWindow,
        d = iframe.contentDocument
    const t =
        d.activeElement && d.activeElement !== d.body ? d.activeElement : d.body
    const press = (key, code, kc, mods = {}, keypress = false) => {
        const init = {
            key,
            code,
            bubbles: true,
            cancelable: true,
            composed: true,
            view: w,
            ctrlKey: !!mods.ctrl,
            shiftKey: !!mods.shift,
        }
        for (const type of keypress
            ? ["keydown", "keypress", "keyup"]
            : ["keydown", "keyup"]) {
            const ev = new KeyboardEvent(type, init)
            Object.defineProperty(ev, "keyCode", { get: () => kc })
            Object.defineProperty(ev, "which", { get: () => kc })
            t.dispatchEvent(ev)
        }
    }
    const sleep = ms => new Promise(r => setTimeout(r, ms))
    press("Home", "Home", 36)
    await sleep(300)
    press("End", "End", 35, { shift: true })
    await sleep(300)
    console.log("text selected to line end? (visually)")
    press("Backspace", "Backspace", 8)
    await sleep(500)
    console.log("line tail deleted?")
    // o: open below. Caret should be at line start now.
    press("End", "End", 35)
    await sleep(300)
    press("Enter", "Enter", 13)
    await sleep(500)
    console.log("new line opened below? If not, retry Enter with keypress=true")
    // Undo both.
    press("z", "KeyZ", 90, { ctrl: true })
    await sleep(500)
    press("z", "KeyZ", 90, { ctrl: true })
    await sleep(500)
    console.log("undone twice? (line restored, line tail restored)")
})()
```

Record per step: worked / nothing / partial. If `Enter` does nothing on keydown-only, re-run its two lines with `keypress=true` added — this decides whether the dispatcher must pair `keypress` for printables (gdocs-vim's approach; §3.4 of the plan already assumes keydown-only for control keys).

`Ctrl+C` (synthetic copy) is deliberately **not** in this spike — it needs the ClipboardEvent dance and is deferred with `p`/`yy`.

Things are moving but hard to follow. I think it worked.

### 2d. Delete-family diagnosis (a11y mode; explains `x`/`X`/`D`/`dd` failing)

The a11y mirror is a plain `div[contenteditable=true] > p > span` DOM and
motions work, so the delete failure is in the effector path
(`deleteRichSelection`: apply range → synthetic Backspace →
consume-or-execCommand). This probe isolates each step. Click into the
doc, caret mid-word, then run from Tridactyl's command line (IIFE — no
global leakage) and **watch the visible document**:

```vim
js (()=>{const f=document.querySelector(".docs-texteventtarget-iframe");const w=f.contentWindow;const d=f.contentDocument;const s=d.getSelection();const n=s.anchorNode;if(!n||n.nodeType!==3)return "no text anchor — click into the doc first";const before=n.nodeValue.length;const off=s.anchorOffset;s.setBaseAndExtent(n,off,n,Math.min(off+1,n.nodeValue.length));setTimeout(()=>{const s2=d.getSelection();console.log("selection kept:",s2.anchorNode===n&&s2.focusNode===n,"range:",s2.anchorOffset,"to",s2.focusOffset);const t=d.activeElement||d.body;const ev=new w.KeyboardEvent("keydown",{key:"Backspace",code:"Backspace",bubbles:true,cancelable:true,view:w});t.dispatchEvent(ev);setTimeout(()=>console.log("consumed:",ev.defaultPrevented,"| node text length:",n.nodeValue.length,"(was",before+") | did the visible char vanish?"),400)},200)})()
```

| Observation | Meaning | Decision |
| --- | --- | --- |
| selection **not** kept (range reset) | Docs re-takes the selection before the key lands | fix `deleteRichSelection` for Docs: re-apply after a tick / wait for selectionchange quiescence |
| selection kept, consumed:true, char **deleted** | the pieces work in isolation | the add-on bug is in how `x` builds/applies its range — debug with logging at implementation time |
| selection kept, consumed:true, char **not** deleted | Docs consumes the synthetic Backspace but ignores it → the add-on would *false-succeed* | mark deletes **keys-first** in the `docs` policy (the fallback must fire before the DOM attempt, not after) |
| consumed:false, char not deleted | the key is ignored entirely | try the beforeinput variant below; if that also fails, deletes need the DOM/execCommand route (open) |

Beforeinput variant (the add-on already has this for Slate-class editors —
`dispatchSyntheticBeforeInput`; a11y mirrors are built for assistive tech,
which drives edits through beforeinput):

```vim
js (()=>{const f=document.querySelector(".docs-texteventtarget-iframe");const w=f.contentWindow;const d=f.contentDocument;const s=d.getSelection();const n=s.anchorNode;if(!n||n.nodeType!==3)return "no text anchor";const off=s.anchorOffset;s.setBaseAndExtent(n,off,n,Math.min(off+1,n.nodeValue.length));setTimeout(()=>{const t=d.activeElement||d.body;const ev=new w.InputEvent("beforeinput",{inputType:"deleteContentBackward",bubbles:true,cancelable:true});t.dispatchEvent(ev);setTimeout(()=>console.log("beforeinput consumed:",ev.defaultPrevented,"| did the visible char vanish?"),400)},200)})()
```

### 2e. The execCommand probe (decides the delete fix)

§2d proved the add-on reaches `deleteRichSelection`'s final step, so this
probe replicates exactly that step — select one character, then
`execCommand("insertText", "")` — and watches both the mirror and the
visible document. Re-queries the mirror each time so a re-render cannot
fool the log. Click into the doc first, caret mid-word:

```vim
js (()=>{const f=document.querySelector(".docs-texteventtarget-iframe");if(!f)return "IFRAME NOT FOUND — are you on an OPEN Google Doc (not the file list, not the Notion tab)?";const d=f.contentDocument;const s=d.getSelection();const n=s.anchorNode;if(!n||n.nodeType!==3)return "no text anchor — click into the doc first";const before=(d.activeElement||d.body).textContent;const off=s.anchorOffset;s.setBaseAndExtent(n,off,n,Math.min(off+1,n.nodeValue.length));setTimeout(()=>{const ok=d.execCommand("insertText",false,"");console.log("execCommand returned:",ok,"| mirror now:",(d.activeElement||d.body).textContent.slice(0,80),"| was:",before.slice(0,80),"| did the VISIBLE doc change?");setTimeout(()=>console.log("after 1s mirror:",(d.activeElement||d.body).textContent.slice(0,80),"| now press a REAL arrow key — does the character come back?"),1000)},200)})()
```

Observed (2026-12-06, first attempt): `f is null` — the iframe selector
found nothing, so it almost certainly ran on the wrong tab (on the Notion
tab or the Docs file list, `.docs-texteventtarget-iframe` doesn't exist).
The snippet above is hardened: it now reports the failure reason instead
of throwing. Run it on an **open document**.

| Observation | Meaning | Decision |
| --- | --- | --- |
| execCommand ok:true, char gone from mirror **and** visible doc, stays gone after a real key | everything works in isolation | the add-on bug is in `x`'s range building / an exception — watch the console while pressing `x` and report any error |
| ok:true, mirror changed, visible doc unchanged | Docs never syncs programmatic edits into its model (mirror-only edit) | no DOM deletion channel in a11y mode: check what Vim-For-Docs does for `x`/`dd` (prior art); possibly motions-only Docs MVP |
| ok:true but the char comes back after a real keypress | Docs reverts the mirror from its model | same as above — the model→mirror sync wins |
| ok:false / nothing anywhere | the mirror rejects execCommand outright | same conclusion; investigate `dispatchSyntheticBeforeInput` variants at implementation time |

Also open the browser console (F12) and press `x` via the add-on once — any
logged error from the content script is worth more than every probe above.

### 2f. The delete channel, Vim-For-Docs style (decides the add-on fix)

Prior art (§0, round 5) says deletes work via a keyCode-patched Backspace
with the editor focused. This probe replicates that exact recipe with a
delay so the page is focused at dispatch time (click back into the doc
within 1.5 s; leave one character to the left of the caret):

```vim
js setTimeout(()=>{const f=document.querySelector(".docs-texteventtarget-iframe");if(!f)return console.log("not on a doc");const d=f.contentDocument;const t=d.activeElement||d.body;const init={key:"Backspace",code:"Backspace",bubbles:true,cancelable:true,view:window};const ev=new KeyboardEvent("keydown",init);Object.defineProperty(ev,"keyCode",{get:()=>8});Object.defineProperty(ev,"which",{get:()=>8});t.dispatchEvent(ev);new KeyboardEvent("keyup",init);console.log("focused, keyCoded Backspace — did the character left of the caret vanish?")},1500)
```

Deletes → the add-on fix is small and identified: give the Docs key
dispatch `keyCode`/`which` and focus discipline (sites.ts / dispatcher
detail, adapting Vim-For-Docs's Apache-2.0 recipe with attribution).
Nothing deletes → the composite theory is wrong; fall back to the §0
round-5 analysis and re-derive before writing code.

**Observed (2026-12-06): it deletes.** The character left of the caret
vanished — the delete channel is confirmed, and with it the composite
failure theory: the add-on's `dispatchSyntheticKey` fails on Docs purely
through event shape (missing `keyCode`/`which`) and focus discipline.
Spike closed on this question.

## 3. Notion, part B/C — synthetic arrows and programmatic focus (console)

Click into a middle block first, then in the web console:

### 3a. Synthetic ArrowDown at a block boundary (kill test)

```js
;(async () => {
    const blockOf = el => el?.closest?.("[data-block-id]")
    const where = () => {
        const el = document.activeElement,
            s = getSelection()
        return {
            block: blockOf(el)?.dataset?.blockId,
            caret: s.anchorNode
                ? s.anchorNode.nodeType === 3
                    ? `text@${s.anchorOffset}`
                    : `${s.anchorNode.nodeName}@${s.anchorOffset}`
                : null,
        }
    }
    console.log("before:", where())
    const el = document.activeElement
    const init = {
        key: "ArrowDown",
        code: "ArrowDown",
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
    }
    for (const type of ["keydown", "keyup"]) {
        const ev = new KeyboardEvent(type, init)
        Object.defineProperty(ev, "keyCode", { get: () => 40 })
        el.dispatchEvent(ev)
    }
    await new Promise(r => setTimeout(r, 400))
    console.log("after ArrowDown:", where())
})()
```

Put the caret on the **last line of the block** before running. If `block` changed, Notion acts on untrusted keys — boundary moves can be keys, and Notion's own column logic comes free.

### 3b. Programmatic focus of the next block

```js
;(async () => {
    const blocks = [...document.querySelectorAll("[data-block-id]")].filter(b =>
        b.querySelector?.('[contenteditable="true"]'),
    )
    const focusedBlock = document.activeElement.closest("[data-block-id]")
    const i = blocks.indexOf(focusedBlock)
    console.log("blocks with editables:", blocks.length, "focused index:", i)
    if (i < 0 || i + 1 >= blocks.length) return console.log("no next block")
    const next = blocks[i + 1].querySelector('[contenteditable="true"]')
    next.focus()
    await new Promise(r => setTimeout(r, 500))
    const s = getSelection()
    console.log(
        "focus stuck:",
        document.activeElement === next,
        "block:",
        document.activeElement.closest("[data-block-id]")?.dataset?.blockId,
        "caret:",
        s.anchorNode?.nodeType === 3
            ? `text@${s.anchorOffset}`
            : s.anchorNode?.nodeName,
    )
    // Notion may place the caret itself; note WHERE (start/end/clickless).
})()
```

blocks with editables: 9 focused index: -1 no next block

### 3c. Caret write inside a block, post-focus

```js
;(async () => {
    const editable = document.activeElement
    const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT)
    const first = walker.nextNode()
    if (!first)
        return console.log("no text node — is the right element focused?")
    getSelection().setBaseAndExtent(first, 0, first, 0)
    await new Promise(r => setTimeout(r, 500))
    const s = getSelection()
    console.log(
        "caret write stuck:",
        s.anchorNode === first && s.anchorOffset === 0,
        "still focused:",
        document.activeElement === editable,
    )
})()
```

If 3b works but 3c does not stick, Notion re-takes the caret on focus — that is a compare-then-write signal (re-apply after a tick), not a dead end. Record it as such.

### 3d. Delayed `:js` retries (focus-safe)

The console steals the block's focus, so the 3b/3c results are unreliable
from devtools. Run these from Tridactyl's command line instead, then
click into a middle block's text **within the 4-second delay**; watch the
F12 console for the logs (content-script logs appear there too).

```vim
js setTimeout(()=>{const b=document.activeElement;const blocks=[...document.querySelectorAll("[data-block-id]")].filter(x=>x.querySelector('[contenteditable="true"]'));const blk=b?.closest("[data-block-id]");const i=blocks.indexOf(blk);console.log("focused idx:",i,"of",blocks.length,"leaf:",b?.className?.slice(0,60));const next=blocks[i+1]?.querySelector('[contenteditable="true"]');if(!next)return console.log("no next block");next.focus();setTimeout(()=>{const s=getSelection();console.log("focus stuck:",document.activeElement===next,"caret:",s.anchorNode?.nodeType===3?"text@"+s.anchorOffset:s.anchorNode?.nodeName)},600)},4000)
```

```vim
js setTimeout(()=>{const ed=document.activeElement;const first=document.createTreeWalker(ed,NodeFilter.SHOW_TEXT).nextNode();if(!first)return console.log("no text node");getSelection().setBaseAndExtent(first,0,first,0);setTimeout(()=>{const s=getSelection();console.log("write stuck:",s.anchorNode===first&&s.anchorOffset===0,"still focused:",document.activeElement===ed)},600)},4000)
```

Observed (2026-12-06): `focus stuck: false` / `write stuck: true still
focused: true`. The focus result is ambiguous: React may have re-rendered
and moved focus to a *twin* node (then `document.activeElement === next`
is false even though the next block effectively has focus). Which block
actually has it — compare ids, not nodes:

```vim
js setTimeout(()=>{const b=document.activeElement;const blocks=[...document.querySelectorAll("[data-block-id]")].filter(x=>x.querySelector('[contenteditable="true"]'));const from=b?.closest("[data-block-id]")?.dataset?.blockId;const i=blocks.indexOf(b?.closest("[data-block-id]"));const next=blocks[i+1]?.querySelector('[contenteditable="true"]');if(!next)return console.log("no next block");next.focus();setTimeout(()=>{const a=document.activeElement;console.log("from:",from,"to:",a?.closest("[data-block-id]")?.dataset?.blockId,"same node:",a===next,"caret offset:",getSelection().anchorOffset)},600)},4000)
```

Observed (2026-12-06): `blocks: 9 focused block: undefined idx: -1
activeEl: whenContentEditable` — the block list is found, but
`document.activeElement` was a **`.whenContentEditable` element with no
`[data-block-id]` ancestor** while the caret was live in a block (the
selection anchored at text@84). This is a probe-design discovery with a
design consequence: **resolve the current unit from the selection anchor,
never from `document.activeElement`** — it also retroactively explains
the original `focused index: -1`. (The focused element may have been the
page title or an overlay; either way activeElement is unreliable on
Notion.) The selection-based variant below:

```vim
js setTimeout(()=>{const s=getSelection();const n=s.anchorNode;const el=n?(n.nodeType===3?n.parentElement:n):null;const blk=el?.closest("[data-block-id]");const blocks=[...document.querySelectorAll("[data-block-id]")].filter(x=>x.querySelector('[contenteditable="true"]'));const i=blocks.indexOf(blk);console.log("anchor el:",el?.className?.slice(0,40)||el?.tagName,"| block:",blk?.dataset?.blockId,"idx:",i,"of",blocks.length);const next=blocks[i+1]?.querySelector('[contenteditable="true"]');if(!next)return console.log("no next — click a PARAGRAPH in the middle (not the title)");next.focus();setTimeout(()=>{const s2=getSelection();const a=document.activeElement;console.log("to block:",a?.closest("[data-block-id]")?.dataset?.blockId,"same node:",a===next,"caret:",s2.anchorNode?.nodeType===3?"text@"+s2.anchorOffset:s2.anchorNode?.nodeName)},600)},4000)
```

`to` ≠ `from` → focus effectively landed on the next block through a
re-rendered node: unit navigation can use focus writes, resolving units
fresh each time (never hold element references). `to` = `from` → focus
writes are dead on Notion; `{`/`}`/`gg`/`G` defer or go by keys, and
`j`/`k` boundary crossing (already proven by synthetic arrows) carries
the load.

### 3e. Content-realm arrow probe (the production construction)

3a proved the channel from the page console; this probe runs it from the
content script using exactly the construction the production
`dispatchSyntheticKey` uses (page-realm constructor via
`window.KeyboardEvent`, keydown+keyup, no waivers). Run it, click into a
block on its **last line** within 1.5 s, and watch whether the caret
moves to the next block:

```vim
js setTimeout(()=>{const el=document.activeElement;const KC=window.KeyboardEvent;const ev=new KC("keydown",{key:"ArrowDown",code:"ArrowDown",bubbles:true,cancelable:true});el.dispatchEvent(ev);new KC("keyup",{key:"ArrowDown",code:"ArrowDown",bubbles:true,cancelable:true});console.log("content-realm dispatch done — did the caret move to the next block?")},1500)
```

If it moves, Notion's entire boundary mechanism is green-lit in the exact
production context, and the `dispatchSyntheticKey` helper needs at most
a keyup/modifier addition — no separate dispatcher module for the MVP.

Observed (2026-12-06): **the caret did NOT move.** But the negative is
confounded: the proven 3a construction includes `view` and `composed`,
which this variant omitted (Notion's handler may filter on `event.view`,
or blocks may sit where `composed` matters). The parity variant below
replicates 3a exactly except for the realm, and logs what it actually
dispatched to (given the `.whenContentEditable` discovery, the target
itself is worth seeing):

```vim
js setTimeout(()=>{const el=document.activeElement;console.log("target:",el.className?.slice(0,50),"| contenteditable:",el.getAttribute("contenteditable"));const KC=window.KeyboardEvent;const init={key:"ArrowDown",code:"ArrowDown",bubbles:true,cancelable:true,composed:true,view:window};const ev=new KC("keydown",init);el.dispatchEvent(ev);new KC("keyup",init);console.log("parity dispatch (view+composed) — did the caret move to the next block?")},1500)
```

If parity moves the caret → the production construction is
`dispatchSyntheticKey` plus `view`/`composed` — trivial. If parity also
fails → a genuine realm barrier for Notion keys, and boundary moves fall
back to the DOM route (focus + caret writes), making the selection-based
§3d the decisive probe instead.

**Round-5 escalation — §3e v3 (the one to run):** given the §3d discovery
that Notion's `activeElement` can be an overlay, this version targets the
**selection's own element**, and includes the full proven shape
(`view`, `composed`, patched `keyCode`), using plain `new KeyboardEvent`
exactly as Vim-For-Docs does on Docs. Click into a block's **last line**
within 1.5 s:

```vim
js setTimeout(()=>{const s=getSelection();const n=s.anchorNode;const el=n?(n.nodeType===3?n.parentElement:n):document.activeElement;console.log("target:",el.className?.slice(0,50));const init={key:"ArrowDown",code:"ArrowDown",bubbles:true,cancelable:true,composed:true,view:window};const ev=new KeyboardEvent("keydown",init);Object.defineProperty(ev,"keyCode",{get:()=>40});Object.defineProperty(ev,"which",{get:()=>40});el.dispatchEvent(ev);new KeyboardEvent("keyup",init);console.log("did the caret move to the next block?")},1500)
```

Moves → boundary keys for Notion; the target must be resolved from the
selection, never `activeElement`. Does not move → keys are dead on
Notion and boundary moves go by DOM focus + caret writes — in that case
the §3d logs (anchor el / block / idx / to block) become the next probe.

**Observed (2026-12-06): it moves.** The caret moved to the next block —
boundary moves go by keys on Notion, with the selection-anchored target
and the full event shape as the production construction. §3d (focus
writes) is no longer needed for the boundary mechanism; it remains only
as an optional carrier for `{`/`}`/`gg`/`G`. Spike closed on this
question.

## 4. `:js` rehearsal (content-script realm)

Validates the Xray path the real implementation will use. Two runs have now failed on *snippet mechanics*, not the channel:

- Run 1 failed at the strict-mode `keyCode` patch (`TypeError: setting getter-only property "keyCode"` — plain assignment cannot shadow the getter-only prototype property) — but **everything before that line worked**: the realm constructor, `view: w`, and `dispatchEvent`.
- Run 2 failed at parse time: `SyntaxError: redeclaration of non-configurable global property d` — Tridactyl's `:js` evaluates in a **persistent global lexical environment**, so the top-level `const d` from run 1 is still there and a second top-level `const d` is a redeclaration. Lesson: **all `:js` snippets must be IIFE-wrapped** (fresh scope per run). Nothing was dispatched in run 2.

Corrected, IIFE-wrapped. First **without** any keyCode patch — Docs' handlers are modern enough that they may only read `key`/`code`:

```vim
js (()=>{const f=document.querySelector(".docs-texteventtarget-iframe");const w=f.contentWindow;const d=f.contentDocument;const t=d.activeElement||d.body;const ev=new w.KeyboardEvent("keydown",{key:"ArrowRight",code:"ArrowRight",bubbles:true,cancelable:true,composed:true,view:w});t.dispatchEvent(ev);new w.KeyboardEvent("keyup",{key:"ArrowRight",code:"ArrowRight",bubbles:true,cancelable:true,view:w});return "dispatched — did the caret move?"})()
```

If the caret moves, the dispatcher needs **no waivers at all**. If it does not, patch with an own accessor instead of an assignment:

```vim
js (()=>{const f=document.querySelector(".docs-texteventtarget-iframe");const w=f.contentWindow;const d=f.contentDocument;const t=d.activeElement||d.body;const i={key:"ArrowRight",code:"ArrowRight",bubbles:true,cancelable:true,composed:true,view:w};const ev=new w.KeyboardEvent("keydown",i);Object.defineProperty(ev.wrappedJSObject,"keyCode",{get:()=>39});Object.defineProperty(ev.wrappedJSObject,"which",{get:()=>39});t.dispatchEvent(ev);new w.KeyboardEvent("keyup",i);return "patched dispatch done"})()
```

If `Object.defineProperty` through the waiver also fails, record it — the fix is gdocs-vim's `driver.js` construction order (MIT; adapt with attribution, per the plan doc §3.4). The realm-rejecting e2e fixture will pin whichever construction wins.

**Observed (2026-12-06):** the immediate first variant dispatched and
nothing moved — but that run is **confounded**: `:js` executes while the
commandline still holds window focus, so Docs may ignore keys in a
blurred document. The second variant failed differently: `ev.wrappedJSObject`
is **undefined** on events constructed via the page realm's constructor
from the content script — the waiver patch route is not available as
assumed. Both results are recorded; the realm question now only matters
if default-mode Docs support is pursued. When testing it, use the delayed
form (dispatch after the commandline has closed and focus returned):

```vim
js setTimeout(()=>{const f=document.querySelector(".docs-texteventtarget-iframe");const w=f.contentWindow;const d=f.contentDocument;const t=d.activeElement||d.body;const ev=new w.KeyboardEvent("keydown",{key:"ArrowRight",code:"ArrowRight",bubbles:true,cancelable:true,composed:true,view:w});t.dispatchEvent(ev);new w.KeyboardEvent("keyup",{key:"ArrowRight",code:"ArrowRight",bubbles:true,cancelable:true,view:w});console.log("dispatched after delay — did the caret move?")},1500)
```

## 5. Smoke tests with the built add-on

With the POC add-on installed and `contrib/vim-edit.rc` sourced.

**Notion:** focus a paragraph block, press `<Escape>` (should enter input mode), then try each key and record works / declines / wrong:

`h l j k 0 ^ $ w b e x X D dd yy o O cc ciw u`

Expected from the analysis: within-block keys work; `j`/`k` at the last / first line decline; `gg`/`G`/`{`/`}` decline; `dd` clears the block's text but leaves the (now empty) block. Note anything that **corrupts** — that outranks everything else in this spike.

**Docs:** click into the document, `<Escape>`, try the same keys. With the accessibility setting **on**, the DOM-mirror path is live: motions are expected to work (see findings §0); `x` is known-broken (open). With accessibility **off** (canvas mode), everything should decline silently — run the toggle test to confirm the two-mode split. Confirm the document is unharmed afterwards. Also run:

```vim
js document.querySelector(".docs-texteventtarget-iframe")?.contentDocument?.activeElement?.tagName
```

and record the answer (confirms the content script sees the deep target the way `dc725c2e` intends).

## 6. Results template

Copy into the results section (or a new `spike-results.md`) and fill in.

```
Date:            <yyyy-mm-dd>
Firefox:         <version>
OS:              <os>
Add-on build:     <zip or n/a for console stages>

NOTION
A1 ArrowDown at boundary:   <moves to next block, preserves column>
A2 ArrowUp at boundary:     <moves to next block, preserves column>
A3 Click-focus placement:   <click point>
A4 Backspace at start:      <merged!>
A5 Backspace on empty:      <block deleted!>
A6 Enter at end:            <new block!>
A7 Ctrl/Cmd+A:              <block-scoped!>
A8 focused element skeleton: <pasted outerHTML snippet>
3a synthetic ArrowDown:     <worked>
3b programmatic focus:      <stuck? caret stays put>
3c caret write:             <caret write stuck: true still focused: true>
smoke works/declines/corrupts: <per-key notes>

DOCS
2a target/caret:            <? see notes>
2b motions that moved:      <list>; that did not: <list>
2c Shift+End selection:     <worked?>
   Backspace delete:        <worked?>
   Enter (keydown only):    <worked / needed keypress>
   Ctrl+Z undo:             <restored?>
4  :js realm rehearsal:     <worked / failed how>
smoke:                      <all declined silently? any corruption?>
deep target via :js:        <element tag>

VERDICT (check one per site)
Notion mechanism:           [synthetic arrows | DOM focus+write | hybrid | DEAD — report]
Docs fallback:              [build (motions+destructive) | motions only | DEAD — report]
```

Decision mapping: Docs 2b+2c green → build the fallback table MVP as scheduled (step 2 of "Near-term direction"); Notion 3a green → boundary moves by keys, unit walks by DOM; 3a dead but 3b/3c green → all-DOM cross-block motion; both dead → stop and report before writing code.

Notion outer html of a block:

<div data-virtual-item-slot="true" style="position: relative; width: 100%; min-width: 0px; min-height: 88px;"><div data-index="4" style="width: 100%; display: flex; flex-direction: column; align-items: stretch; min-width: 0px;"><div style="width: 100%; max-width: 423px;" data-block-id="42aac1eb-fa4e-801d-be7e-d620214330c0" dir="auto" class="notion-selectable notion-text-block"><div style="width: 100%; padding-top: 6px; padding-bottom: 6px; padding-inline: 6px;"><div style="color: inherit; fill: inherit; display: flex; border-radius: 6px;"><div style="width: 100%;"><div class="x78zum5"><div id=":r1nh:" class="content-editable-leaf-rtl notranslate" style="max-width: 100%; width: 100%; white-space: break-spaces; word-break: break-word; caret-color: var(--c-texPri); padding-top: 2px; padding-bottom: 2px; padding-inline: 2px;" spellcheck="true" placeholder="Press / to insert blocks" contenteditable="true" data-content-editable-leaf="true" role="textbox" aria-multiline="true">How does that fit with our rule that integration branches may only be amended from MRs and not pushed directly?</div><div style="position: relative; inset-inline-start: 0px;"></div></div></div></div></div></div></div></div>

## 7. Final verdicts (spike complete, 2026-12-06)

Round 6 closed every open mechanism question:

- **§2f: deletes.** The delayed, `keyCode`-patched, focused Backspace
  **deleted the character** — the composite theory is confirmed. The
  add-on's delete-family failure has an identified, small cause:
  `dispatchSyntheticKey` sends keydown without `keyCode`/`which` and
  without focus discipline; Docs' editing pipeline ignores it and
  `deleteRichSelection` falls through to the never-syncing `execCommand`.
  Fix: upgrade the key dispatch for Docs targets using the Vim-For-Docs
  recipe (Apache-2.0, adapt with attribution).
- **§3e v3: Notion boundary moves.** The selection-anchored ArrowDown
  with the full event shape (`view`, `composed`, patched `keyCode`,
  plain `new KeyboardEvent`) **moved the caret to the next block** —
  boundary moves go by keys; the dispatch target must be resolved from
  the selection anchor, never `document.activeElement`.
- Notion §3d (focus writes) and Docs §4 (hidden-iframe realm rehearsal)
  are no longer needed: keys carry both mechanisms, and prior art
  proves plain construction works in the content realm.

**Final state of knowledge:**

| Surface | Reads | Caret | Deletes | Inserts | Notes |
| --- | --- | --- | --- | --- | --- |
| Docs a11y mirror | block model on the mirror; windowed — whole-doc reads need select-all materialization | selection writes (works today) | keys + `keyCode`/`which` + focus (§2f) | `beforeinput insertReplacementText` + `DataTransfer` (from Vim-For-Docs source; verify at implementation) | undo/redo + clipboard via menu clicks; default (canvas) mode unsupported; requires screen reader AND Braille support |
| Notion blocks | within-block block model (works today) | within-block selection writes (work) | within-block existing page-first (works); `dd` = clear + Backspace-at-start | existing (works) | boundary `j`/`k` by keys (§3e v3); `{`/`}`/`gg`/`G` via unit walks, clamped to rendered blocks (virtualized list); units resolve from the selection anchor |

**Implementation is unblocked.** Order per the plan doc's Steps: `sites.ts`
with both policies → `dispatchSyntheticKey` upgrade (keyCode/which, view,
keyup, modifiers; then the beforeinput insert helper) → Docs delete fix →
Notion boundary seam → `dd` on Notion, inserts on Docs → the two hostile
fixtures (the Docs-like fixture's handler must insist on patched
`keyCode`, which would have caught the original bug) → real-site passes
with the §5 smoke lists.
