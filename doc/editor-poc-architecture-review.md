# Architecture review: Vim-like editor POC

Review of commit `d8ef801d` ("🤖 Local Vim-like editor mode POC"), written for the
architecture/cleanup round. It covers performance (measured, not guessed), what the
POC reuses from existing Tridactyl editor code and whether that is still the right
base, duplication, and a proposed target architecture with a stepwise migration
plan guarded by the local e2e suites.

Sections 1–7 are the original review and its landed-step log (kept for
history). **A future agent should start at §8** — the handover:
workflow and file map (§8), distilled design principles (§9),
hard-won facts about pages, Firefox and the test rig (§10), and
what is open at wrap-up (§11).

## 1. Inventory: what exists today

| Piece | Size | Role |
|---|---|---|
| `src/lib/editor.ts` | 489 lines | The legacy `text.*` readline command surface only; no Vim implementation or re-export |
| `src/lib/vim/` | 3,512 lines | The opt-in `vim.*` layer: command modules (`search`, `find`, `indent`, `visual`, `operator`, `motion`, `edit`, `put`, `yank`, `history`, `commands`, `modes`) and its support modules (`caret`, `text`, `dom`) |
| `src/lib/vim/commands.ts` | 158 lines | The `vim.*` command surface and its mode/register/yank metadata |
| `src/lib/vim/modes.ts` | 183 lines | Field-mode list, status-ring logic, key policy, default mode maps |
| `src/lib/config.ts` | +17 lines | Imports the default maps from `vim/modes.ts` and declares the mode-map settings |
| `src/content/editor.ts` | 31 lines | The legacy `text.*` router: focus routing and commandline-frame forwarding |
| `src/content/vim.ts` | 76 lines | The `vim.*` router: page target, register, mode transitions, one-key capture, mode-exit cleanup |
| `src/background/vim.ts` | 19 lines | Remote `vim.*` proxy over `editorfn_vim` |
| `src/parsers/editormodes.ts` | 119 lines | Editor-mode parsers, one-key capture, mode-exit cleanup |
| `contrib/vim-edit.rc` | 111 lines | Opt-in binds: input mode, editor modes, colourscheme, site tweaks |
| `e2e_tests/*.local.test.ts` | 50 suites, 221 tests | The behavior net for all of the above |

The original review measured `editor.ts` at ~1,660 lines before the module
split (§6.4) — sizes above are current.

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
13. **Review fixes: landed.** Five defects from a fresh diff review.
   (a) Linewise visual p over the only line, every line, or any unit set
   with no sibling anchor deleted the selection and then dropped the
   register: `putOverUnits` required a surviving sibling to paste
   against. It now clears only the units after the first and pastes the
   register's lines into the surviving first unit, one opened line per
   further line, so the register is never lost after the deletion.
   (b) Backward search could not wrap from the first match:
   `lastIndexOf(query, Math.max(0, from - len))` clamps to 0 and
   re-finds the match at the very start of the text. The wrapscan
   arithmetic now lives in the pure `searchWrapIndex`, tested from both
   ends. The same clamp made `F`/`T` from the line's first character
   "find" the character under the caret itself. (c) `editorchar` was
   missing from the mode-display lists, so arming f/t/r showed INSERT
   and the green insert ring; it now has its own CHAR label and ring
   colour. (d) Visual line `>` took the anchor line rather than the
   topmost selected one when the selection was reversed. (e) `i\``/`a\``
   from a text-anchored caret directly after a code span declined: the
   adjacency check only ran for element-anchored selections, while a
   text node next to the span is the common browser anchor. Every fixed
   path is pinned in its local suite; the new pure helpers
   (`searchWrapIndex`, the `vimFindTarget` boundaries, bracket and quote
   pairs) have unit tests in `editor_text.test.ts`, the first in that
   module. Behaviour notes: `*`/`#` match the word as a literal
   substring, not with Vim's word boundaries, and `ib`/`ab` take the
   nearest of (), {} or [] - a deliberate superset of Vim's parens-only
   ib/ab. The docstrings now say so.
14. **Review-driven simplification: landed.** (a) `searchEditor` reuses
   the whole-editor `editorText`/`globalOffset` model instead of its own
   block join and inverse mapper; `blockCaretAt` now also serves range
   starts and arbitrary points. (b) Editor mode lists live once in
   `state_content.ts` (`editorFieldModes`, `isEditorFieldMode`), so the
   display code and the controller cannot drift apart again. (c) The
   proxy's six command tables became one `commandMeta` record
   (enter/exit/arms/register/yank/pageSearch). (d) One
   `inputCaret`/`inputSelectionEnds` replaces twenty textarea
   selection-direction dances; `lineSelectionBounds` makes clamping and
   the anchor-vs-topmost choice explicit; `parenPair`/`bracketPair`
   share one scanner; `searchWrapIndex` reads with early returns.
   (e) `editor_dom` gained jsdom tests for the caret/offset model, and
   `editor_text`'s tests grew to cover line bounds, visible ends, word
   bounds, cw, paragraphs, half-page line moves and `%`. (f) The six
   touched e2e suites share `editor_fixture.ts` (page server, common
   bindings, navigation) instead of thirty-line copies.
15. **The change-caret guarantee now covers the d/x family: landed.**
   `D`/`C` (`delete_to_line_end`) and `x` (`delete_under_caret`) capture
   the block-local caret before deleting and reuse `keepChangeCaret`
   after it, so a page that resets the caret on a programmatic
   deletion cannot move the change start. Pinned in
   `editor_change_caret` against a fixture whose input handler drops
   the caret at the block start, for D, C and x, plus the typed
   replacement landing at the restored point. `dd` is deliberately
   unchanged: it removes the caret's block instead of editing text, and
   its native fallback already places the caret at the following line's
   start; a new multi-paragraph pin in the same suite covers it. The
   frozen `editor_open_lines` heading test now asserts its intent
   (heading intact, NEW a sibling block, neighbors untouched) instead
   of pinning Firefox's `<p>` vs `<div>` choice, so the editor sweep is
   green and regressions cannot hide behind a known failure.
16. **Multi-line visual indent: landed.** `>`/`<` in `editorvisual` and
   `editorvisualline` now indent or outdent every line the selection
   spans instead of only the caret's or topmost line. Lines are
   processed one at a time through the page's own Tab/Shift-Tab,
   collapsing to each line's start first (a Tab on a whole selection
   renests it in one go on Jira); indent runs bottom-up and outdent
   top-down so restructuring one line cannot move the ones still to do,
   and a line the page re-rendered away is skipped. The caret returns
   to the selection's first line, as in Vim. Testing exposed that
   `dispatchListKey` resolved the list item through `editorBlocks`,
   which only returns leaf blocks: a parent `<li>` that had just gained
   a nested list stopped being a block, so the next Tab declined. It
   now resolves `closest("li")` from the caret's DOM point. Pinned in
   `editor_indent` for a two- and a three-line linewise selection, a
   reversed anchor, a top-down outdent, a character selection and the
   textarea decline.
17. **f/t/F/T as operator motions: landed.** `dfx`, `dtx`, `dFx`,
   `dTx`, `yfx` and `cfx` work by adding the four finds to
   `editoroperatormaps`: they arm the existing one-key capture, and
   `vim_char_apply` checks for a pending operator. It builds the
   charwise range in the block model, reusing the operator delete/yank/
   change path (and so `keepChangeCaret` for c). f/F include the found
   character and t/T stop before it; a target equal to the caret or a
   missing one aborts and consumes the operator. Escape and non-
   character keys cancel the operator too (`vim_char_cancel`), not just
   the capture. The proxy's `operator_apply` special case became
   `commandMeta.operator`, shared by both commands. Pinned in the new
   `editor_find_operator` suite for all four finds, yank+paste, change
   with typing, the adjacent and missing aborts, Escape, and a
   textarea. Counts (`d2fx`) remain deferred with the rest.
18. **The Vim layer is now an opt-in library: landed.** The Vim commands
   live under `src/lib/vim/`: `search.ts`, `visual.ts`, `find.ts`,
   `operator.ts`, `indent.ts` and `modes.ts`. The mode maps moved out of
   `config.ts` (which now references them), the field-mode list and
   status-ring logic moved out of `state_content.ts`/`content.ts`, and
   `inputCaret` / `inputSelectionEnds` moved from `editor_utils.ts` to
   `editor_caret.ts`, reverting that generic util file. The opt-in binds
   moved from `tridactylrc` to `contrib/vim-edit.rc`; the old
   `tridactylrc` shim was later dropped (step 19). No behaviour change:
   unit tests and the editor sweep are green.
19. **Unrelated changes split out: landed.** The branch now contains only
   the Vim layer and its support. `editor_utils.ts` is back to upstream:
   its `setContentEditableValues` boundary fix was a core selection fix
   that the block-model Vim commands do not use. The keypress overlay for
   demo recordings moved to its own `demo/keypress-overlay` branch; its
   config setting, controller hooks and CSS left this branch. `_` is now
   bound in input mode next to `^` (`text.vim_motion
   line_first_nonblank`), was already in the visual and operator maps,
   and the unrelated browse-mode `nmaps` scroll binding was dropped. The
   repo's `tridactylrc` shim was dropped; source `contrib/vim-edit.rc`
   directly. The legacy `backward_rich_edit` regression test left with the
   `setContentEditableValues` fix; that core fix remains recoverable from
   the POC checkpoint if it is wanted upstream. Unit suite: 975 tests;
   the legacy/rich-text and all `vim_*` e2e suites are green alongside the
   editor sweep.
20. **The command surface and support modules are fully split: landed.**
   All remaining Vim implementation left `editor.ts`: normal-mode
   motions now live in `vim/motion.ts`, delete/change in `vim/edit.ts`,
   open-line and put in `vim/put.ts`, yanks in `vim/yank.ts`, native
   history in `vim/history.ts`, the operator dispatcher in
   `vim/operator.ts`, and visual put in `vim/visual.ts`. The support
   modules moved under the Vim layer as `vim/caret.ts`, `vim/text.ts`
   and `vim/dom.ts`. `editor.ts` is now the untouched legacy readline
   file plus one re-export block; its six previously-modified commands
   (`kill_word`, `backward_kill_word`, `forward_char`, `backward_char`,
   `previous_line`, `next_line`) are back to their pre-Vim versions, and
   the Vim rc/e2e bindings use new `text.vim_*` motions instead. The
   rich-word fixes and their local suites are parked on
   `park/rich-word-fixes`. The full editor/Vim e2e sweep is green.
21. **Editor-mode policy left the content controller: landed.** The
   `blockUnmapped` boolean and the `text.operator_cancel` special case
   in `controller_content.ts` moved into
   `src/parsers/editormodes.ts`, which wraps the generic parser for
   the input, visual and operator modes. The controller now only acts
   on `response.isMatch`, matching the existing `editorchar`, `gobble`
   and `nmode` parsers. Operator-pending now cancels on every dead-end
   key, not just printable/editing keys: blocked keys are consumed,
   while navigation keys such as arrows cancel and still reach the
   page. The pending operator is a single object now, since the mode is
   global, instead of a `WeakMap`; stale state for a removed or
   different editor is discarded. The new dead-end case and the key
   classification are pinned in `editor_mode_recovery` and
   `vim/modes.test.ts`.
22. **Transient editor state and command metadata fully left core:
   landed.** The `commandMeta` table moved from `content/editor.ts`
   into `vim/commands.ts`; the proxy now only applies the metadata.
   The one-character capture parser moved from
   `parsers/editorcharmode.ts` into `parsers/editormodes.ts`, sharing
   the editor key policy and the `text.vim_char_cancel` constant in
   `vim/modes.ts`. Mode changes now clear transient state explicitly:
   leaving `editoroperator` cancels the pending operator unless it is
   handing over to the character capture for `dfx`/`ctx`, and leaving
   `editorchar` clears the armed command. The hand-over and cleanup
   paths are pinned in `editormodes.test.ts` and `operator.test.ts`.
23. **The Vim layer has its own command namespace and router: landed.**
   The Vim commands moved from `text.*` to `vim.*` and dropped their
   redundant `vim_`/`editor_` prefixes: `vim.motion`, `vim.find`,
   `vim.search`, `vim.indent`, `vim.operator_start`, `vim.visual_*`,
   and so on. `vim/commands.ts` is now the command surface and metadata;
   `editor.ts` is the untouched legacy readline file with no re-export
   block. `content/editor.ts` is a small text-only router, while the new
   `content/vim.ts` always targets the page editor, owns the unnamed
   register, applies metadata and mode-exit cleanup, and is reached
   through `background/vim.ts` over the new `editorfn_vim` message. The
   `vim.*` route is page-only, so `/`, `?`, `n`, `N`, `*` and `#`
   execute from the commandline without the old `pageSearch` exception.
   `contrib/vim-edit.rc`, the mode maps and all local e2e configs use
   the new namespace; the `text.*` legacy commands are unchanged.

## 7. Risks and open questions

- **Whitespace semantics change.** `selection.toString()` collapses whitespace
  per layout (leading spaces of a paragraph vanish from the current coordinate
  system); a raw TreeWalker join does not collapse. Moving to block-local raw
  text makes "what Vim sees" equal "what is in the DOM" — arguably more
  predictable, and `firstNonBlank`/`0`/`^` keep working on real leading spaces —
  but three existing assertions encode collapse behavior
  (`vim_word_leading_space`, one case in `vim_new_motions`) and would change
  with it. Decision needed: raw (recommended) or replicate collapse per-block.
  **Resolved: raw, landed with step 1.**
- **`%` bracket matching across blocks.** Currently scans the whole rendered
  text; in the block-local model it becomes "scan block, else walk neighbor
  blocks' text lazily". Rare command; a slow path is acceptable.
  **Resolved: whole-editor raw text via `editorTextModel`, step 3 — one
  TreeWalker per block, no selection renders.**
- **Soft wrap vs logical lines.** The current model is logical (`\n`/`<br>`),
  block-local keeps that unchanged — no risk, just confirming intent.
- **Jira validation.** The perf fix also removes most selection churn, which
  the residual `dd` flakiness was tied to; step 1 may make step 5 unnecessary.
  Re-validate `dd`/`D`/`Y` in Jira after step 1 lands.
  **Resolved: the flakiness needed both — step 5's page-first deletion and,
  later, step 11's re-anchored-caret recovery.**

## 8. Handover: how to pick this up

Written at the wrap-up and kept current through the follow-up batches so
a future agent can continue without re-deriving the workflow.

### 8.1 The validation loop

Every change follows the same loop; nothing here is validated by reading
code alone:

1. `node_modules/.bin/tsc --project tsconfig.json --noEmit` and
   `eslint --rule 'guarded-keyboard-listeners: off' --rule
   'unsupported-apis-chrome: off' --rule 'unsupported-apis-firefox: off'
   src/lib/editor*.ts` (the repo's lint rules flag patterns the content
   scripts use on purpose).
2. `npm exec --yes --package yarn@1.22.22 -- yarn run rebuild && \
   node_modules/.bin/web-ext build --source-dir ./build --overwrite-dest` →
   `web-ext-artifacts/tridactyl-1.25.1.zip`.
3. Local e2e in batches — each test is a full Firefox round trip (~3 s),
   so run batches with `--runInBand` and a generous timeout:
   `node_modules/.bin/jest --silent --runInBand --runTestsByPath <files>`.
   The full local editor net is 50 suites / 221 tests; run it as one
   `jest e2e_tests/editor_ e2e_tests/vim_ e2e_tests/input_block_unmapped
   --runInBand` batch (each test is a full Firefox round trip, so a
   generous timeout helps).
4. Real-PM sandbox for anything a page's editor model could see
   (§8.3).
5. User reloads the add-on in their browser and reports from real Jira
   and Slack; the rc changes need `:source
   /home/matthias/git/tridactyl/contrib/vim-edit.rc`.

### 8.2 What lives where

The Vim layer is an opt-in library under `src/lib/vim/`, exposed as its
own `vim.*` command namespace. Rule for new work: **new Vim commands go
in `vim/` and are added to `vim/commands.ts`; `text.*` stays the legacy
readline namespace, and core config/content files only reference the
Vim layer.**

- Legacy text surface: `src/lib/editor.ts` — the readline commands,
  byte-for-byte as before the Vim work. No Vim implementation or
  re-export lives there.
- Vim command surface: `vim/commands.ts` maps the short `vim.*` names
  to the implementation functions and owns their mode/register/yank
  metadata. `vim/search.ts` (/, ?, n, N, *, #), `vim/find.ts`
  (f/t/F/T/r, ; and ,, dfx/ctx), `vim/indent.ts` (>>/<< and visual
  >/<), `vim/visual.ts` (visual motions, text objects,
  delete/yank/change/deselect/put), `vim/operator.ts` (pending d/c/y
  state, dispatch and the shared finish step), `vim/motion.ts`
  (normal-mode hjkl, w/b and block-model motions), `vim/edit.ts` (x,
  D, dd, cc), `vim/put.ts` (o/O, p/P and linewise unit replacement),
  `vim/yank.ts` (Y and whole-line yanks), `vim/history.ts` (native
  u/C-r), and `vim/modes.ts` (field-mode list, status-ring display
  helpers, key policy, default mode maps).
- Vim support modules: `vim/caret.ts` (`inputCaret`,
  `inputSelectionEnds`), `vim/text.ts` (pure string functions), and
  `vim/dom.ts` (block model and page delegation).
- Routing: `text.*` goes through `content/editor.ts`, which targets
  the last-used input and forwards to the commandline frame when it
  has focus. `vim.*` goes through `content/vim.ts` (page target
  only) and the matching `background/vim.ts` proxy over
  `editorfn_vim`; it owns the unnamed register and mode transitions.
- Mode wiring: `config.ts` references the default maps from
  `vim/modes.ts`; the editor-mode parsers, one-key capture and
  mode-exit cleanup are in `src/parsers/editormodes.ts`;
  `content/vim.ts` subscribes to mode changes to clear transient
  state.
- User-facing binds: `contrib/vim-edit.rc` — motions, f/t/r, search,
  indent, operators, o/O, visual-mode entries, the colourscheme and
  site tweaks. Source it directly; the old `tridactylrc` shim was
  dropped. Compiled defaults carry the visual and operator mode
  internals, so the rc only decides what *input mode* exposes.
- `src/lib/vim/dom.ts`'s `caretPoint` is the single place the caret
  enters the block model; `deleteRichSelection` is the single place a
  rich deletion is delegated. New commands should route through both
  rather than reimplementing.

### 8.3 The real-ProseMirror sandbox

`/tmp/opencode/pm-sandbox/` (scratch, not in the repo — recreate from this
recipe if missing): a hand-bundled ProseMirror editor that mirrors the
Jira repro documents, served to headless Firefox with the built add-on
installed.

- `entry.js` builds the schema/doc/keymap **plus a Jira-style input
  rule** (prosemirror-inputrules): typing `` `text` `` converts to a
  code mark, both backticks gone, caret after the mark — the exact
  behavior that surfaced the re-anchored-caret and change-caret bugs.
- Rebuild the bundle with
  `./node_modules/.bin/esbuild entry.js --bundle --format=iife --outfile=pm-test.js`.
- Probe pattern (see `probe-code-convert.js`, `probe-backtick-code.js`):
  `installAddon(newest web-ext-artifacts zip)`, wait for the second tab
  (the add-on's newtab — this is where `window.tri` exists), set config
  there, `driver.get(fixture)`, then wait for a **page marker**
  (`window.view`), never for `window.tri` (§10, fact 8).
- The probes live outside the repo; the repo's own guard is the e2e
  suite, and the sandbox is for questions the fixtures can't answer
  ("does PM's model accept this?").

## 9. Design principles, distilled

The step log (§6) records *what* landed; this records *why*, so future
changes stay coherent.

1. **Page-first, consume-or-fallback — once, generically.** Any edit
   that changes document *structure* goes: apply the range → yield one
   page turn → synthetic key (Backspace/Enter/Tab) → if the page
   `preventDefault`s, it owns the edit through its model; otherwise
   restore the range and `execCommand`. No app-specific branches exist
   in the code and none should: the only site-specific things live in
   the rc (`bindurl` for Jira's Ctrl+Y redo, the Slack hint-mode binds).
2. **Vim semantics are ours to enforce, compare-then-write.** Where Vim
   defines a caret position and a page can differ, we enforce it *after*
   the page's edit, by comparing the block-model caret with the
   Vim-defined point and writing only on mismatch — ProseMirror/Jira,
   which already comply, never see an extra selection write (this is
   what keeps the Slack fix from being a "workaround"). Landed for `c`;
   the same pattern extends to any other reported misplacement.
3. **Block-local raw text for everything block-scoped; whole-editor raw
   text only for genuinely cross-block semantics.** Raw means no
   whitespace collapse, `<br>` is `\n`, one trailing `<br>` and
   placeholder ZWSP are invisible. Quote/paren objects, `%` and search
   use `editorTextModel` (block texts joined by newlines); everything
   else must not — that boundary is what keeps commands O(block).
4. **Text-level selection endpoints, always.** Element-level endpoints
   make Firefox strip neighboring whitespace and ProseMirror map
   boundaries asymmetrically onto a span's outside. Every selection
   helper (`selectCodeSpan`, `visualTextObject` ranges, delete ranges)
   resolves into text nodes.
5. **Modes exit on attempt, enter on success; failures consume state.**
   A mode that blocks unmapped keys must never outlive the key meant to
   finish it, or the user is stranded: exits fire when the finishing
   command runs, succeeded or not; a failed `operator_apply` consumes
   the pending operator; a key that can neither run nor extend cancels
   it. Entries stay success-gated so nothing half-applied strands
   either.
6. **Decline rather than approximate.** `r` on hard breaks (no line
   joining), `>>`/`<<` outside lists (never a tab character into rich
   text), `openLine` on unrecognized split shapes, quote objects on
   lines without a pair: a declined command beats a corrupted document,
   and a decline is always *silent no-op + consume*, never an error
   surface.
7. **Fix in the shared helper, not the call sites.** The re-anchored
   caret recovery went into `caretPoint` (every block-model consumer
   recovered at once), the change-caret guarantee into the two `c` entry
   points. Call-site patches multiply divergent behavior; helper fixes
   multiply coverage.
8. **Performance is a correctness property here.** The block model
   exists because the old global offset mapper mutated the selection to
   *measure* (O(N²) renders) and that churn is what desynchronized
   ProseMirror. "Fast" and "does not fight the page's editor" are the
   same design; any new command must be O(block) and render-free.
9. **Decisions explicitly taken, do not relitigate without cause:**
   undo/redo stay native `execCommand` (re-tested working on both Jira
   and Slack; no delegation code, per user decision — site-specific
   history needs go to the rc); `lineSelections` stays a WeakMap (§6.4);
   visual-mode exits deselect, freeing keys like `f` for the user's
   hint-mode binds; `;`/`,` and `n`/`N` repeat the ORIGINAL direction
   and never rewrite stored state; code spans are `code`, `tt` and
   `span.code` — ADF's real set, no style sniffing; misdirected smart
   quotes (close-shaped with none open) start pairs.

## 10. Hard-won facts about pages, Firefox and the test rig

Each of these cost a debugging session; none is obvious from the code.

**Pages and editors**

1. Jira is ProseMirror + Atlassian's ADF. ADF renders the inline code
   mark as `<span class="code" spellcheck="false">`, **not** `<code>`
   (verified in `@atlaskit/adf-schema`, `schema/marks/code.js`, fetched
   from unpkg — it also parses `code`, `tt` and pre-wrap/monospace
   spans). When a site's DOM is unknown, read its shipped schema source
   instead of guessing; the local fixture had `<code>` and lied.
2. ProseMirror/Firefox append `<br class="ProseMirror-trailingBreak">`
   and ZWSP placeholder text nodes around trailing breaks. Never place
   selection endpoints inside them — editing one desyncs the page's
   model. `isPlaceholderText` is exactly `textContent === "\u200b"`.
3. ProseMirror eats one adjacent space on delete+type near an emptied
   mark — page-native, not ours to fix. Corollary for fixtures: a
   handler that *manufactures* a double space will be normalized by
   Firefox's next keystroke, and your assertion then measures Firefox,
   not your fix. Design fixtures without collapsible-space noise.
4. PM split-at-end moves the caret into the new block; split-at-start
   leaves it with the pushed-down text. `openLine` verifies the opened
   unit against a pre-Enter snapshot instead of assuming either.
5. Pages consume untrusted synthetic keydown for editing keys —
   Backspace, Enter, Tab(+Shift) — and `preventDefault` means "handled".
   No editor acts on synthetic *arrow* keys; that path is dead, and the
   open-lines fixture that once faked ArrowUp was masking this.
6. Editors rewrite the DOM around the caret when applying their own
   formatting (Jira's backtick input rule) and the selection can come
   back anchored on an element *above* every block. Symptom signature:
   motions using the block model die while h/l (native caret) still
   work. That signature is how step 11 was diagnosed.
7. Slack deletes through its own model, drops the emptied code span,
   merges neighbors and lands the caret at the END of the merged run.
   The user's two-span observation ("caret just before the second
   span") is what identified the mechanism — one precise repro beats a
   page of speculation, so ask for exactly that.
8. Smart quotes guess direction: a quote typed after a word character
   becomes close-shaped, so `i"abc"` can arrive as `i”abc”`. A
   close-shaped quote with none open therefore *starts* a pair.

**Firefox**

9. `selection.toString()` collapses whitespace per layout AND inserts
   `\n` between block elements; `range.toString()` differs. Caret-
   measuring helpers must pick one and account for separators (see
   `vim_motions`' `pos()`: `"abc\ndef"` is 7, not 6).
10. A collapsed textarea selection reports direction `"forward"`,
    never `"none"`.
11. `document.execCommand("delete"/"insertText","")` places the caret at
    the deletion start — the good default — but strips neighboring
    whitespace at element-level endpoints (see fact 4 in §9).
12. `window.tri` exists only on extension pages (the newtab, the
    commandline frame), **not on ordinary pages**. "tri is undefined on
    my fixture" does not mean the content script is missing — bound
    keys acting is the real evidence. Waiting for `window.tri` after
    navigating to a fixture will time out 100% of the time.
13. Real `<C-u>`/`<C-d>` cannot be intercepted for testing (Firefox
    reserves them); the suites use F9/F10 substitutes.
14. PM input-rule handlers receive `(state, match, start, end)` where
    `end` is the caret *before* the typed char — the typed char is not
    in the document yet, and the handler must include it in its
    transaction. Getting this backwards silently eats a character.

**Test rig**

15. After `driver.get`, content-script state may lag navigation; wait
    for a page marker (`window.view`, an element) rather than for
    `window.tri` (see fact 12). Config is set on the newtab *before*
    navigating — it persists in background storage.
16. Backticks inside an `executeScript` template literal terminate it.
    Build such strings page-side: `String.fromCharCode(96)`.
17. UTF-8 fixtures (curly quotes) need
    `Content-Type: text/html; charset=utf-8` or the assertions read
    garbage.
18. The geckodriver PATH warning is noise (Selenium Manager resolves
    it). For probes outside the repo, run node with
    `NODE_PATH=/home/matthias/git/tridactyl/node_modules`.
19. The repeatable debugging loop that cracked the last four bugs:
    reproduce the *page's* misbehavior in a local fixture that mimics
    it (a Backspace handler that misplaces the caret like Slack; a
    host-anchored selection like Jira's conversion), fix, pin with an
    e2e test, then confirm no-op-ness against real ProseMirror. A
    hostile fixture needs no access to the site and guards the fix
    forever.

## 11. What is open at wrap-up

State: branch `feature/vim-edit`, add-on built as
`web-ext-artifacts/tridactyl-1.25.3.zip`. The user's own commits are
interleaved in the history (vim theme, C-r redo, mode-coloured editor,
visual-hints-return-to-input) — treat them as load-bearing user
preferences, not POC scaffolding to clean up. The legacy rich-word
fixes and their suites are parked on `park/rich-word-fixes`; this branch
does not ship changes to the pre-existing editor commands.

**Deferred features, in the recommended order** (each is a batch with
its own design questions; all were consciously postponed):

1. **Counts** (`3w`, `d2w`) — touches the controller parser, the
   operator maps and every motion; do this first because dot-repeat and
   registers build on the count-aware plumbing. Deferred again by
   explicit user decision.
2. **Dot-repeat** (`.`) — needs a recorded edit description per change
   path; the change-caret point machinery is a natural place to hang it.
   Deferred by explicit user decision.
3. **Registers** beyond the unnamed one (`"a`–`"z`, `+`/`*`), then
   macros (`q`/`@`). Deferred by explicit user decision.
4. The small deferred commands: `R`, regex/smartcase search, `gn`.

**Known gaps, none user-visible so far:**

- `caretPoint`'s re-anchor mapping prefers the *following* block, while
  Firefox's own `h` from a host-level anchor moves to the preceding
  text end. One block of asymmetry in a state that should never persist
  past one keypress; acceptable unless a real workflow notices.
- Undo/redo are native `execCommand` only, by explicit user decision;
  site-specific history handling belongs in the rc (see the Jira
  `bindurl`), not the code.

**Confirmed in production:** Slack `ci\`` re-validated by the user after
`592f0e63` — the caret now lands at the change start, closing the last
open item at wrap-up. Nothing else awaits confirmation.

**Upstream reality:** this is a local POC, not upstream-ready, and
`AGENTS.md` sets hard constraints for any Tridactyl PR: first PR under
50 lines, only relevant files/lines, no e2e tests submitted (they are
local guards), 🤖-prefixed commits/PRs, and a documented human test. The
50 local suites and the rc-driven setup are POC artifacts. If pieces are
extracted later, the self-contained candidates are: the `caretPoint`
re-anchor recovery, the misdirected-smart-quote pairing, the `span.code`
detection, and the change-caret guarantee — each is small, generic and
comes with a focused fixture. The command surface as a whole would need
an upstreaming discussion about default maps and scope before any of it
leaves this branch.
