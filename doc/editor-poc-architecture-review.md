# Architecture review: Vim-like editor POC

Review of commit `d8ef801d` ("🤖 Local Vim-like editor mode POC"), written for the
architecture/cleanup round. It covers performance (measured, not guessed), what the
POC reuses from existing Tridactyl editor code and whether that is still the right
base, duplication, and a proposed target architecture with a stepwise migration
plan guarded by the local e2e suites.

## 1. Inventory: what exists today

| Piece | Size | Role |
|---|---|---|
| `src/lib/editor.ts` | ~1,660 lines added | All Vim commands, motions, text objects, visual modes, operators, yank/put, open lines, undo/redo, rich-text block model |
| `src/lib/editor_utils.ts` | +16 lines | Placeholder-skip in `blockBoundary` helpers (well: `getContentEditableValues`/`setContentEditableValues` live here unchanged) |
| `src/lib/config.ts` | +85 lines | Default maps for the three editor modes |
| `src/content/editor.ts` | +42 lines | Command proxy: focus routing, unnamed register, mode transitions |
| `src/content/controller_content.ts` | +34 lines | Three new mode parsers, key blocking for editor modes |
| `tridactylrc` | 72 lines | Input-mode bindings, Jira-specific tweaks, documented limitations |
| `e2e_tests/*.local.test.ts` | 44 files, 116 tests | The behavior net for all of the above |

## 2. Performance: measurements and root cause

### 2.1 Measurements

End-to-end via the built add-on, headless Firefox, plain 100-paragraph
contenteditable, caret mid-line 50 (timings are keypress→effect; headless numbers
vary by ~2x between runs, the *shape* does not):

| Command | 100-line plain box | Dominant work |
|---|---|---|
| `x`, `w` | < 10 ms | `selection.modify` only — no offset machinery |
| `h/j/k/l` | < 10 ms | `selection.modify` only |
| `dd` | 15–30 ms | `blockBoundary` + range delete — no offset machinery |
| `D` | 80–300 ms | global offset machinery (see below) |
| `$`, `e` | 100–300 ms | global offset machinery |
| `{`/`}` | ~100 ms | per-block `selectionOffsetAt` loop |
| `D` @ 10/25/50/100/200 lines | 8/14/32/82/254 ms | superlinear, see below |

On Jira the same commands take **seconds** (user report), for the combination of
reasons in 2.3.

### 2.2 Root cause: one architectural choice

Everything slow funnels through the *rendered-offset coordinate system* inherited
from Tridactyl's existing contenteditable support (`editor_utils.ts`):

- `getContentEditableValues(e)` — the "where is the caret in text terms" query —
  works by mutating the selection three times and calling
  `selection.toString()` on the **whole document** three times.
- `setContentEditableValues(e, …, start, end)` — the "put the caret at text
  offset N" operation — walks **every DOM position** in the editor and, at each,
  does `selection.setBaseAndExtent(e, 0, node, i)` plus a full-document
  `selection.toString()`, comparing lengths until the offset is found.

Measured per single mapping pass (page-world replica of the exact algorithm):
**2,102 positions / 66 ms at 100 lines; 4,203 / 133 ms at 200 lines.** Each
position render is O(document), positions are O(document) → the mapper is
**O(N²)**. A single `D` runs this mapper twice (caret, target) plus four
`getContentEditableValues` calls (12 more full renders). `D`'s total intrinsic
work is ~4,200 whole-document selection renders; that is the 80–300 ms on a plain
box and, with the multipliers below, seconds in Jira.

Every command that answers "where am I / move me in *text* coordinates" pays this
tax: `D`, `Y`, `$`, `e`/`ge`, `{`/`}` (worse: one `selectionOffsetAt` *per block*),
`C-u`/`C-d`, visual motions, `cw`, operator+motion generally. Commands that avoid
text coordinates are exactly the fast ones (`h/j/k/l`, `x`, `w/b` via DOM peek,
`dd` via block boundaries).

### 2.3 Why Jira multiplies this

1. A Jira description has far more DOM per block than `<p>Line N…</p>` — marks,
   mentions, code spans, lists, hard breaks — so the walker visits more positions
   per block (constant-factor up).
2. Each of the thousands of `setBaseAndExtent` calls dirties selection state.
   The browser coalesces `selectionchange` (we measured ~2 events per command),
   but each coalesced event makes ProseMirror re-read the DOM selection and
   reconcile — after a command that ended on a very different selection than its
   internal model expects. That is the same reconciliation race behind the
   residual `dd` flakiness: performance and robustness share one root cause here.
3. `selection.toString()` forces rendering/layout work; on a full-size page with
   a complex stylesheet each of the thousands of renders is more expensive than
   in the probe page.

### 2.4 The fix, measured

A block-local prototype (find the caret's block, render *that block's* text once
with a TreeWalker, compute the target in block-local coordinates, one
`setBaseAndExtent`, one `execCommand`) runs in **~1 ms at both 100 and 200
lines** — constant in document size, two to three orders of magnitude below the
current path, and it never mutates the selection to *measure* anything.

## 3. Reuse inventory: what we kept from Tridactyl, and verdicts

| Existing piece | How the POC uses it | Verdict |
|---|---|---|
| `applyToElem` | All textarea command bodies; handles input-type quirks | **Keep** — small, correct, load-bearing |
| `wrap_input` / `needs_text` (`editor_utils.ts`) | Only the *legacy readline commands* (`kill_word`, `beginning_of_line`, …). None of the new Vim commands use it | **Keep for legacy; do not extend.** Its contenteditable half routes through the slow offset mapper, so anything new must not adopt it |
| `getContentEditableValues` / `setContentEditableValues` | The core of every new text-coordinate operation | **Replace.** This is the perf bottleneck (2.2), the biggest Jira fragility (2.3), and the reason three parallel mappers exist (4.1). The whole POC should move to the block-local model |
| `getWordBoundaries` / `wordpattern` config | Legacy word commands only; Vim words use `vimWordClass` | **Keep as legacy.** Two word models (readline wordpattern vs Vim classes) is intentional — different semantics |
| `selection.modify` pattern (`move_caret`, `vim_word_native`, `delete_under_caret`) | `h/j/k/l`, `x`, `w/b` | **Keep and extend.** Fast, markup-preserving, editor-friendly. It is the right primitive for caret-local operations |
| Content command proxy (`src/content/editor.ts`) | All `text.*` dispatch, register, mode transitions | **Keep, restructure.** The `get`-handler if/else chain is 20 lines of special cases — make it a `(command → mode)` table |
| Controller mode parsers (`generic.parser`) | The three new modes plug in cleanly | **Keep as-is.** Best reuse in the POC |
| `editor_utils.getLineAndColNumber`, rot13/jumble etc. | Untouched | **Keep** (out of scope) |

Net: the POC already diverged where it mattered (block model, placeholder
awareness, synthetic keys) but kept the one piece that should have been replaced
first — the global offset mapper. The freedom to diverge should be used there.

## 4. Duplication and complexity hot spots

1. **Three offset mappers for the same question.** `selectionOffsetAt`
   (offset *of* a DOM position), the `position()` walker inside
   `setContentEditableValues` (DOM position *for* an offset), and
   `contentEditablePoint` (a wrapper that re-measures text to call the walker).
   All three are O(N²), all three mutate the selection, each has its own
   boundary quirks. One block-local bijective mapper replaces all three.
2. **Two block models.** `editorBlocks(e)` (leaf blocks via `querySelectorAll`,
   used by line/word machinery) and `topLevelBlocks(e)` (direct children, used by
   paragraph/half-page). Overlapping but not identical; `{`/`C-d` resolve the
   caret's top-level index separately from `dd`'s leaf-block resolution. Unify
   into one block model with explicit parent/child traversal.
3. **Two word engines.** `vim_word_native` (DOM peek walker, rich text) and
   `vimWordTarget` (pure, on rendered text, textareas + fallbacks). With
   block-local text the pure engine can serve both; the DOM peek survives only
   as the effector of "move by word" if we want Firefox-native cluster handling.
4. **Twin functions.** `vim_motion`/`visual_motion` differ only in
   caret-vs-selection application; `vim_motion`'s textarea branch and
   `applyToElem`-based bodies repeat a `selectionDirection` dance in ~10
   commands.
5. **Repeated "block containing focus" resolution.** The
   `focusNode === e ? childNodes[focusOffset] || childNodes[focusOffset-1] :
   focusNode` + `find(block.contains(node))` pattern is copy-pasted in
   `delete_line`, `yankWholeLine`, `yank_to_line_end`, `visual_line_start`,
   `currentTopLevelIndex`. Extract one `caretBlock(e)`.
6. **`operator_apply`'s ternary chain** (13 branches mapping motion → selector).
   A `Record<motion, selector>` table reads and tests better.
7. **`lineSelections`/`renderLineSelection`** — visual-line mode keeps selection
   state as block indices in a WeakMap and re-renders the selection from them,
   because DOM selections across blocks were awkward. With a single
   block-boundary range model this can collapse to real selections.
8. **Mode transitions in the proxy** — the if/else chain from §3.

## 5. Target architecture

Four layers, each independently testable; the pure middle layer is shared by
textareas and rich text.

```
Layer A  DOM primitives (rich text only)
         editorBlocks / lineUnit / blockBoundary / isPlaceholderText
         + NEW: blockText(block)      one TreeWalker pass, O(block):
                                      text nodes joined, <br> → "\n",
                                      placeholder nodes skipped
         + NEW: caretBlock(e)        one implementation of "which block,
                                      which node/offset"

Layer B  Caret model  (one type, one function)
         EditorCaret = { block, node, offset, blockText, textOffset }
         caret(e) -> EditorCaret | null          O(block)
         setCaret(e, block, textOffset)          O(block)
         textarea adapter: { value, selectionStart } ↦ same shape

Layer C  Pure text functions  (already mostly exist!)
         lineBounds, firstNonBlank, vimWordRuns, wordEndTarget,
         backwardWordEndTarget, bracketTarget, wordTextBounds,
         quotePair/parenPair, changeWordTarget, lineMoveTarget…
         all operating on blockText + textOffset (or textarea value)

Layer D  Effectors (all DOM writes go through these)
         moveCaret(e, target)            selection.modify or setCaret
         selectRange(e, from, to)        one setBaseAndExtent
         deleteSelection(e)              execCommand("insertText","") —
                                          with the page-first option:
                                          synthetic Backspace when a rich
                                          editor takes responsibility
         insertText(e, text)             execCommand
         dispatchSyntheticKey            already exists (o/O/p/P)
```

Commands become 3–5 lines each: `caret → pure function → effector`. As a concrete
example, `D` in the new model: `caret(e)` (O(block)), `lineEnd =
visibleLineEnd(caret.blockText, caret.textOffset)` (string ops), then
`selectRange` from caret to the block-local target mapped back through the same
TreeWalker, `deleteSelection`. Measured: ~1 ms, constant in document size.

What deliberately stays:

- `selection.modify` for `h/j/k/l/x/w` — already fast and editor-friendly.
- The three-mode design and `generic.parser` wiring — proven by the e2e suites.
- Legacy readline commands untouched on the textarea path; their rich-text path
  can either migrate to the block-local model in passing (they are few) or stay
  slow until upstream decides.
- File layout: split `editor.ts`'s POC addition into
  `editor_text.ts` (Layer C pure functions), `editor_dom.ts` (Layer A/B),
  `editor_commands.ts` (commands + Layer D), leaving `editor.ts` as the legacy
  readline module it always was. Reduces the 1,660-line file to four files
  under ~400 lines each.

## 6. Migration plan (small steps, e2e-guarded)

Each step is independently shippable and leaves the local suite green.

1. **Block-local caret model + convert the `$`/`D`/`Y`/`e`/`ge` family.**
   **Landed (post-review).** `buildBlockText`/`blockCaret`/`blockPointToDom`
   implement the model (raw block text: no whitespace collapse, `<br>` as
   newline, one trailing `<br>` and placeholder text invisible). Converted:
   `line_start`/`line_first_nonblank`/`line_end`, `word_end`/`big_word_end` and
   their backward variants (crossing blocks block-by-block), `document_start`
   /`document_end`, and the rich branches of `D`, `Y`, `x`'s decline guard,
   input and visual motions. `Y` also became line-correct on multi-line
   blocks (it previously yanked to the block end). Measured after: `D` is
   **4–7 ms flat at 10/100/200/400 lines** (was 8→254 ms superlinear; seconds
   in Jira). All guard suites pass; the whole e2e batch runtime halved.
   Remaining on the old path: `%`, paragraphs, half-pages, `cw`, text objects.
2. **Paragraph/half-page via the block list only.**
   **Landed.** `{`/`}` and `C-u`/`C-d` resolve the caret's top-level block and
   step the block list; `motionTarget` is now pure (textarea-only cases) and
   `topLevelBlockOffset`/`currentTopLevelIndex`/
   `contentEditableParagraphTarget`/`blockHalfPageTarget` are deleted. Rich
   `{`/`}` measure at the timing floor (~5–25 ms at 100 lines, was ~110 ms of
   per-block global measurement). Guards pass; the only remaining rich paths
   through the global offset machinery are `%`, `cw` and the text objects.
3. **Unify word/text-object engines on block-local text.**
   **Landed.** `iw/aw/iW/aW` and `cw` now compute on the caret's block text
   (line-bounded, so block-local is exactly right). Quote/paren objects and
   `%` need pairs that can span blocks, so they search a whole-editor raw
   text built by `editorTextModel` — block texts joined by newlines, one
   TreeWalker per block, zero selection renders — preserving the
   cross-block curly-quote behavior. `cw` at 100 lines: 23 ms (was the
   O(N²) path); `%` at the timing floor. `w/b` keep their DOM-peek effector;
   only their rare document-edge fallback and the legacy readline commands
   still touch the global offset machinery. Also fixed a test-infra race
   (three clipboard helpers used `tri` right after navigation).
4. **Structural cleanup.** Part one **landed**: `caretBlock` extracted (five
   copies of the block-resolution pattern collapsed), `operator_apply`'s
   13-branch ternary chain became a dispatch table, and the content proxy's
   mode-transition if/else chain became data. The file split **landed** as
   three modules: `editor_text.ts` (383 lines, pure string functions, no DOM
   — unit-testable), `editor_dom.ts` (505 lines, the block model and
   page-delegation helpers), and `editor.ts` (1,437 lines, the command
   surface: legacy readline + Vim commands), with the namespace importers
   (`background/editor.ts`, `commandline_frame.ts`, `content/editor.ts`)
   unchanged. **Reconsidered: keep `lineSelections`.** Collapsing visual line
   mode into real selections requires mapping boundary positions back to
   leaf-block indices, which is exactly the off-by-one tangle the WeakMap
   exists to avoid; the state is mode-local, render-free and cannot desync
   while unmapped keys are blocked. Not worth the complexity.
5. **Optional Jira hardening:** **Landed** (the residual flakiness
   persisted after the perf work). `delete_line`, `delete_to_line_end` and
   `visual_delete` route rich deletions page-first through
   `deleteRichSelection`: apply the range, yield one page turn, dispatch a
   synthetic Backspace so a page editor that handles it (Jira/ProseMirror's
   `deleteSelection`) applies the edit through its own model; restore the
   range and use `execCommand` when nobody takes responsibility. Delegated
   deletions leave the caret to the page; the native fallback keeps the
   explicit caret placement. Validated against real ProseMirror: every
   dd/D case is accepted by PM's model and survives re-render.
6. **Linewise `P` above the first line of a context: landed.** The concrete
   Jira symptom (yy at the start of the first list item, `P`) reproduced
   deterministically against real ProseMirror: the page's Enter at a line
   start opens an empty unit above but leaves the caret with the pushed
   down text, and the old recovery — dispatching a synthetic ArrowUp —
   moved nothing, because no editor acts on an arrow key the browser did
   not itself move the caret for. The paste then landed at the start of
   the original line. `openLine` now moves into the empty block or unit
   the page opened (verified new and empty against a pre-Enter snapshot)
   and declines when the split has an unrecognized shape; the same fix
   covers the former first-line `O` limitation. The open-lines e2e
   fixture no longer handles synthetic ArrowUp, which no real editor
   honors — it previously passed only because the fixture cooperated.
7. **Mode stranding: landed.** A follow-up Jira report (stuck "in insert
   mode", every key blocked until Escape) had two roots. (a) Editor mode
   exits were gated on command success: a transiently failed `yy` or a
   declined visual delete left the user in `editoroperator` /
   `editorvisualline`, where every unmapped key is blocked. Exits now
   fire when the finishing command runs, succeeded or not; entries stay
   success-gated, and a failed `operator_apply` consumes the pending
   operator, as Vim cancels an operator whose motion fails. Linewise `Vd`
   exits through `visual_delete`, so it stranded only when the deletion
   itself failed — the same gate. (b) `cc` was never wired: `c` was
   absent from the operator maps, so the second `c` was unmapped and
   nothing could ever exit the mode — the reliable repro. `cc` is now
   implemented as `Vc`'s edit (empty the caret's block, keep the block so
   the replacement stays in it, skip the deletion when the block is
   already empty so editor placeholders survive) and switches to insert
   mode synchronously after the edit. (c) A key that could neither run
   nor extend a pending operator was merely blocked, leaving the
   invisible pending state until Escape (`cj`, `dq`). The controller
   now cancels the operator on such dead ends, as Vim does; prefix keys
   (`g`, `i`, `a`...) keep their buffer and complete their motions
   normally.
8. **Everyday batch: landed.** One transient `editorchar` mode captures
   a single character for `f/t/F/T` (+`;`/`,` repeats over the caret's
   logical line) and `r` (replace the char under the caret, declining on
   hard breaks; spaces, quotes and Shift pass through the capture).
   Visual `p` replaces the selection with the register - charwise over
   charwise directly, linewise by deleting the touched units page-first
   and putting the register lines where they stood, and over selected
   whole lines a charwise register rewrites the first unit and removes
   the rest; pasting at a list boundary creates a list item, since the
   page's Enter decides the block kind. Search `/`/`?` prompt on the
   command line (the search commands are exempt from the proxy's
   commandline-frame forwarding, since the prompt executes them from
   there), select the match, wrap like `wrapscan`, and `n`/`N`/`*`/`#`
   repeat; the search runs on block texts joined by newlines, so it is
   render-free. `>>`/`<<` (and visual `>`/`<`) change list-item nesting
   through the page's own Tab/Shift-Tab and decline anywhere else -
   never inserting tab characters into rich text. All validated against
   real ProseMirror (model clean, re-render survives). Deferred: `dfx`
   and `ctx`, multi-line indent, `R`, regex/smartcase search, `gn`.
9. **Quote and exit refinements: landed.** (a) Leaving visual or visual
   line mode deselects as in Vim: Escape collapses onto the selection's
   caret end, or into the focus line's start for line selections,
   whose block-range selection has no text-level caret; yank collapses
   to the yanked text's start. (b) `i\``/`a\`` gained the on-line jump
   the other objects have: a caret before a code span on its line takes
   it, with a literal backtick pair on the line winning over a span
   further along. (c) Quote pairing now recognizes pairs that smart
   quotes misdirect: a quote typed after a word character becomes
   close-shaped - Jira turns i"abc" into i”abc” - so a close-shaped
   quote with none open starts a pair instead of being skipped.
10. **Jira's code spans are span.code: landed.** Atlassian's ADF renders
   the inline code mark as `<span class="code" spellcheck="false">`
   (it parses code, tt and pre-wrap/monospace spans too), so `i\``
   found nothing on real Jira - the PM sandbox fixture used `<code>`.
   Code-span detection now takes code, tt and span.code through one
   predicate; everything downstream (text-level endpoints, literal-pair
   priority, on-line jump) is unchanged. Slack's caret jump after `ci\``
   was left alone per decision: site-specific; undo/redo re-tested
   working, so no delegation change there either.
11. **Re-anchored carets no longer strand the block model: landed.**
   After Jira applies its own formatting - the closing backtick turning
   \`text\` into a code span - the DOM selection can come back anchored
   on an element above every block, the host or a wrapper, at an offset
   between children. No block's text walk visits such an element, so
   w/b (and every other block-model motion) declined while h/l, which
   move the browser's own caret, still worked - the caret had to be
   rescued with h/l first, exactly as reported from Jira. A shared
   caretPoint now maps those anchors onto the first block at or after
   the offset, or the last one before it, and both caretBlock and
   blockCaret go through it, so cc/dd and the motions recover alike.
   Reproduced and pinned in vim_motions with a host-anchored selection;
   the PM sandbox (with a Jira-style backtick input rule added) still
   behaves identically for ordinary carets.
12. **c leaves the caret where the changed text began: landed.** Slack's
   editor deletes through its own model, then drops the emptied code
   span, merges its neighbors and lands the caret at the END of that
   merged run - the end of the line for one span, just before the next
   span for two, as reported. Vim instead defines the position: the
   start of the changed text. c now captures the selection start as a
   block-local point before deleting (everything before it survives the
   deletion, so the offset stays valid) and, one page turn after the
   edit completes, puts the caret back only when the page left it
   elsewhere - editors that place it correctly, such as ProseMirror,
   never see an extra selection write. Pinned in editor_change_caret
   against a fixture whose Backspace handler misplaces the caret
   exactly like Slack's, for operator c (both span layouts), visual c,
   and the typed replacement landing at the caret. C (delete to line
   end) keeps its own path and is not covered yet.

## 7. Risks and open questions

- **Whitespace semantics change.** `selection.toString()` collapses whitespace
  per layout (leading spaces of a paragraph vanish from the current coordinate
  system); a raw TreeWalker join does not collapse. Moving to block-local raw
  text makes "what Vim sees" equal "what is in the DOM" — arguably more
  predictable, and `firstNonBlank`/`0`/`^` keep working on real leading spaces —
  but three existing assertions encode collapse behavior
  (`vim_word_leading_space`, one case in `vim_new_motions`) and would change
  with it. Decision needed: raw (recommended) or replicate collapse per-block.
- **`%` bracket matching across blocks.** Currently scans the whole rendered
  text; in the block-local model it becomes "scan block, else walk neighbor
  blocks' text lazily". Rare command; a slow path is acceptable.
- **Soft wrap vs logical lines.** The current model is logical (`\n`/`<br>`),
  block-local keeps that unchanged — no risk, just confirming intent.
- **Jira validation.** The perf fix also removes most selection churn, which
  the residual `dd` flakiness was tied to; step 1 may make step 5 unnecessary.
  Re-validate `dd`/`D`/`Y` in Jira after step 1 lands.
