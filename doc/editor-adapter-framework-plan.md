# Editor adapter framework: implementation plan

Status: proposed, not implemented. This document is a handover for a later agent.

**2026-12-06 update — the direction changed.** The maintainer prefers a
decoupled plugin over an in-core framework. Read "Direction change
(2026-12-06)" (the section after the reading list) before implementing
anything below: the framework is retargeted into a standalone extension,
and the upstream-facing surface shrinks to a tiny, generic guest/claim
protocol. The sections below remain valid as the **guest extension's
internal architecture**; the core-facing parts of the definition of done
(§1) and the file map (§11) are superseded.

**Near-term decision (same day):** stay on the fork — no interface design
yet. The operative milestone is "Near-term direction (2026-12-06)", two
sections down: Notion paragraphs + Docs keypress fallback through one
small `sites.ts` module and a native-key dispatcher. The decoupled
extension remains the recorded long-term direction; it is deferred until
real feature needs accumulate.

Base branch: `feature/vim-edit` (the opt-in Vim editor POC).

Read first:

- `doc/editor-poc-architecture-review.md` — architecture, validation loop, hard-won
  facts about pages/Firefox/the test rig.
- `doc/editor-function-requirements.md` — historical `text.*` requirements and
  the distinction between the legacy readline surface and the Vim layer.
- `AGENTS.md` — upstream constraints. This plan is a local/POC framework
  change, not an upstream-ready patch.

## Direction change (2026-12-06): standalone extension + minimal handshake

Added after two events: a review of this plan (findings below) and a
maintainer conversation. The maintainer prefers a **decoupled plugin
approach** and is willing to adopt a small interface change in core. Both
point the same way, so treat this section as the current direction and the
sections below as the *guest extension's internal architecture*:

> The editor engine moves into a standalone Firefox extension. Tridactyl
> adopts at most a tiny, generic guest/claim protocol (estimate: ~100–200
> lines, extension-agnostic). The dispatcher, adapters, registry, profiles,
> yield semantics and native modes below all survive — relocated into the
> guest, where the `AGENTS.md` size ceilings no longer constrain them. The
> upstream-facing surface shrinks to the handshake and, optionally, a few
> small generic fixes the review doc already flagged as upstreamable.

**Decision (same day):** the extraction track above is deferred, not
abandoned. Work continues on `feature/vim-edit` with the minimal
"two sites, two seams" milestone — see the next section, which supersedes
§6's phases for current work. The maintainer questions below stay open
until interop is revisited with real feature experience. Nothing has been
extracted yet; the reference implementation is branch `feature/vim-edit`.

### The option space

| | Core changes upstream | Guest standalone | Binds live in | Canvas editors | Default `<Escape>` (config.ts:226) | Long-term core burden |
|---|---|---|---|---|---|---|
| A: separate, no handshake | none | yes | guest config | broken (Tridactyl stays normal; `d` closes tabs) | collides unless unbound | zero |
| B: separate + claim protocol — **recommended** | ~100–200 lines, generic | yes | guest config | solved by claim | solved by claim | tiny, generic |
| C: keys stay in Tridactyl (`editorcmd` bridge) | ~200+ lines, editor-shaped | no | Tridactyl config | solved | solved | permanent editor interface |
| D: user-space bundle via `:source`/`:js` | none | n/a | tridactylrc | broken | collides | plugin platform — rejected (§12, sharpened below) |

- **A** works today because stock Tridactyl sits in insert mode in editable
  fields and passes unmapped keys to the page, where a guest's own
  capture-phase listener can act on them. It fails on two defaults: insert
  `<Escape>` (verified fact 4) and canvas editors (fact 6).
- **B** is A plus a frame-scoped claim: the guest announces "I own keys on
  this frame" (DOM `CustomEvent`, or a document attribute); Tridactyl treats
  the claimed frame as ignore mode and optionally shows the guest's mode
  label in the status ring. Generic — gdocs-vim, Vimtion, any modal
  extension could speak it. That is the maintainer pitch: a guest protocol,
  not an editor framework. It also dissolves the per-URL vs per-target
  contradiction in §3.3 (the guest knows it owns the Docs editor iframe, not
  the Docs comment textarea).
- **C** keeps binds, counts and composites in Tridactyl and dispatches
  `editorcmd <name> [args]` as a DOM event the guest executes. A viable
  *later layer* on top of B; a poor starting point: it forfeits the
  standalone story and creates a permanent editor-shaped IPC surface.
- **D** is §12's rejected route, sharpened by fact 3: the one thing a real
  vim layer needs from Tridactyl — modes — is the one thing user space
  cannot have.

Recommended sequence: extract first (A-shaped; the guest works with
vanilla Firefox), pitch B as *the* interface, keep C in reserve.

### Discord-suggested mechanisms, evaluated

Two suggestions from the Tridactyl Discord, checked against the tree:

- **Separate extension + messaging — adopted (option B).** DOM
  `CustomEvent`s are the per-key/claim/status channel (both extensions'
  content scripts share the frame's DOM). Cross-extension
  `runtime.sendMessage(id, …)` is background↔background (`onMessageExternal`
  on the receiver) — fine for a future control plane, wrong for per-key
  traffic (content → own background → other background → other content
  round trips with frame targeting).
- **`:source --url` — adopted as bootstrap only.** It exists
  (`src/excmds.ts:909` → `rc.sourceFromUrl`), runs ex commands in the
  background context, and persists settings; one-shot by design ("the RC
  file is not kept in sync", `excmds.ts:904`). A hosted setup rc can install
  the coexistence `unbindurl`s in one command. It must never load engine
  *code* — remote fetch+eval is option D with a supply-chain problem.
- **"Make it a JS module, import it on input-mode hook" — rejected for the
  engine.** The hook exists (`autocmd ModeEnter <mode-regex> <excmd>`,
  verified fact 2), but a module loaded on it can neither register modes
  (fact 3) nor avoid intercepting keys itself; a resident module with its
  own listeners is the separate extension minus packaging, storage, error
  isolation, updates and AMO distribution. The instinct is right *inside
  the guest*: there, the vim layer is a module loaded on the guest's own
  input-mode hook.

### Verified facts (checked 2026-12-06, branch `feature/vim-edit`)

Each was verified in the tree, not assumed:

1. `:source --url <raw-url>` exists (`src/excmds.ts:909`): fetches an rc and
   runs it; settings persist; not kept in sync.
2. A user-space input-mode hook exists: `autocmd ModeEnter/ModeLeave
   <mode-regex> <excmd>`, fired from content-state changes
   (`src/content.ts:93–95`; rules at `src/excmds.ts:4971–4992`). Good for
   glue; not an engine seam.
3. **Modes are a closed set in core.** `ModeName` is a fixed union
   (`src/content/state_content.ts:4–16`), the parser table is a fixed record
   (`src/content/controller_content.ts:168–183`), editor key policy lives
   in `src/parsers/editormodes.ts`. User-space code cannot register a mode,
   a parser entry or a key-blocking policy — the vim layer's defining UX
   (swallowing unmapped keys, operator pending, one-key capture, ring
   colours). This is why option D cannot reproduce the POC.
4. **Stock Tridactyl binds insert-mode `<Escape>` and `<C-[>` →
   `composite unfocus | mode normal`** (`src/lib/config.ts:226–227`). Not a
   POC-rc artifact: any guest editor collides out of the box, and the
   unfocus steals the field.
5. Both engines see every key: Tridactyl attaches capture-phase
   keydown/keyup per window/iframe (`src/content.ts:116–158`); a guest does
   the same; cross-extension listener order is unspecified. Passive engines
   don't fight; collisions happen exactly where both act. Coexistence is a
   protocol, not code.
6. **Canvas editors are the hard collision.** No editable element →
   Tridactyl stays in normal mode while the guest edits (`j`/`k` scroll,
   `d` closes the tab). Related core fact the in-core plan missed:
   `controller_content.ts:250–252` kicks any editor field mode back to
   normal when the deep target is not editable, so in-core native modes
   would have been evicted on canvas sites anyway.
7. DOM events are spoofable by the page. A spoofed claim can stand Tridactyl
   down on that page — a mild DoS surface (pages cannot otherwise block
   extension capture listeners). Consider a gating setting; document the
   trust model in the handshake spec.
8. **Extraction is cheap.** The vim layer's imports outside `vim/`:
   `editor_utils` (9 modules), `keyseq` (`modes.ts`), `state_content`
   (`commands.ts`), plus routing glue (`content/vim.ts`, the 19-line
   `background/vim.ts` proxy, `parsers/editormodes.ts`, the controller
   parser entries, the config maps). Tridactyl is Apache-2.0: vendoring
   `keyseq` and friends with attribution is clean.
9. `DOM.activeElement()` already descends shadow DOM and same-origin
   iframes (`src/lib/dom.ts:1083–1104`); the guest's target tracking can
   vendor this or reimplement it.
10. The review doc's §10 fact 5 still governs the native-key bet: no
    editor acts on synthetic *arrow* keys; default actions don't run for
    synthetic events. The channel works only where pages own their key
    handling (Docs' hidden iframe does; ProseMirror does not — though it
    does consume synthetic Backspace/Enter/Tab, which the page-first
    deletion relies on). "Generic fallback" was the wrong label — see the
    findings list below.

### Review findings that apply wherever the code lives

The review of §0–§12 that prompted this update, keyed by the section they
amend so they survive the relocation into the guest:

- **§0/§3 diagram — "generic fallback" is the wrong frame.** The
  native-key channel is a per-site-validated channel for pages that own key
  handling, not a fallback for unknown sites. Consequences: never
  auto-enable; the working list is short (Docs, maybe Notion,
  Monaco-class editors).
- **§3.4 — no readback means no decline path.** "Return true if at least
  one event was dispatched" makes "decline gracefully" impossible when a
  page silently ignores synthetic keys. Honest mitigations: opt-in gating,
  motion-first defaults, emphatic docs.
- **§5/Appendix A — rank native defaults by blast radius.** Motions:
  harmless no-ops when ignored. `x`/`X`: one char. `D`: if `Shift+End` was
  ignored, `Backspace` eats from wherever the caret actually is. `o`/`O`
  dispatch `Enter` — on an unvalidated page that can submit a form. Ship
  motion-only defaults; destructive and Enter-dispatching binds are
  documented opt-ins after the user confirms motions.
- **§6 Phase 0 — spike the destructive chain, not just motions.**
  Shift+Arrow selection + Backspace, Enter, synthetic copy, and two-key
  sequencing within one tick, on real Docs and Notion, with the stop
  condition unchanged. The value proposition is edits; edits are where
  half-processed sequences corrupt.
- **§3.1 — cut the primitives to what has consumers.** Nothing calls
  `read/caret/setCaret/select/edit` on the DOM path under the transitional
  rule; the native path needs `press`. Keep
  `element/root/capabilities/press/focus` now; the optional-methods shape
  makes adding primitives later free.
- **§3.1 — `absoluteCaret` is a trap.** "Set the caret to a text offset" is
  the name of the deleted O(N²) global offset mapper (review doc §2).
  Redefine as block-local, or drop it before any adapter is built against
  it.
- **§3.2 — capabilities must be computed per target at `create()`.** Email
  and number inputs reject `setSelectionRange` (see the comment in
  `src/lib/dom.ts` `focus()`); plaintext-only contenteditables exist.
  Static adapter constants are lies that defeat gating. `"via keys"` is a
  mechanism, not a capability; `dom: nativeKeys` is a dead bit.
- **§3.2 — `commandCapabilities` is a tax.** The mode maps already keep
  `vim.*` off native targets; a router-level fact ("vim.* needs a DOM
  target, native.* needs nativeKeys") covers the user-misbind case until a
  real command needs finer gating.
- **§3.3 — the per-URL override vs per-target capability contradiction
  dissolves under the claim protocol.** The guest owns exactly the surface
  it handles; no URL heuristics are needed in either extension.
  Capabilities stay per-target.
- **§3.5 — drop profile `binds`.** They duplicate `bindurl` (or the
  guest's own binds) and invent a precedence subsystem across two storage
  systems. Profiles carry data only (`match/target/capabilities/keys`); the
  setup rc or the guest's importer prints the suggested binds.
- **§3.7 — collapse the URL lists.** `vimadapternativeurls` and
  `vimadapteryieldurls` are two extra URL-matching mechanisms beside
  `seturl`; one setting plus `seturl` (or the guest's per-URL matching) is
  enough.
- **§3.7 — decide profile storage now: storage-first.** A
  messenger-directory load is untestable in the e2e rig; config-storage (or
  the guest's `browser.storage`) with file import as convenience is
  testable and survives reloads. "Decide during implementation" was a
  smell.
- **§1/§6 — cut Phase 4 from the definition of done.** The plausible
  built-in adapters are Docs and Notion, both maintainer-authored; the
  declarative subsystem waits for a third validated site.
- **§4/§6 Phase 3 — yield was mislocated.** Input mode is entered by the
  user's binds (`contrib/vim-edit.rc:12`), not by the controller
  auto-switch, which only ever goes to insert — the pass-through state
  yield wants. Fact 4 makes the insert-`<Escape>` unbind a *default*
  requirement, not a POC-rc one. In the guest world: the claim protocol
  handles Tridactyl; the guest's own yield handles
  gdocs-vim/Vim-For-Docs/Vimtion (port §4 semantics unchanged); the setup
  rc carries the `unbindurl`s.
- **§7 — the mock-dedicated-extension fixture is over-built.** The
  claim/yield contract is "Tridactyl's listeners neither preventDefault
  nor cancel, and mode does not change" — assertable with a page-level
  listener; no second temporary add-on required.
- **§2/§11 — fold the parallel routers.** `content/vim.ts` plus a would-be
  `content/native.ts` duplicates the proxy shape the review doc spent
  §6.14/§6.22 deduplicating. One command router with per-namespace
  metadata when the guest migrates.
- **§3.1 — module naming.** `src/lib/editor/` collides with the legacy
  `editor` vocabulary the review doc §8.2 ring-fences. Inside the guest,
  keep the layer under one roof (`vim/` or similar).

### What moves where

| Original piece | New home |
|---|---|
| §3.1–§3.3 interfaces, registry, capabilities | Guest internals, with the amendments above |
| §3.4 native dispatcher | Guest (`src/lib/nativekeys/` equivalent) |
| §3.5 profiles | Guest; cut from DoD; storage-first |
| §3.6 modes/commands, §5 native surface | Guest's own mode machinery — the substrate it currently borrows from core (see below) |
| §3.7 config/excmds | Guest's own config and command surface |
| §4 coexistence | Splits: guest↔Tridactyl = claim protocol; guest↔dedicated extensions = guest-internal yield; bootstrap = one `:source --url` rc |
| §6 phases | Phase 0 unchanged (extended per the findings); the rest become guest milestones |
| §7 testing | Port the rig to the guest's web-ext; keep the hostile-fixture methodology (review doc §10 fact 19) |
| §11 file map | Superseded as a core map; becomes the guest's module map |
| Upstream surface (all Tridactyl ever adopts) | The claim/stand-down handshake in sub-50-line PRs; optionally the generic fixes the review doc flagged upstreamable (`caretPoint` re-anchor recovery, misdirected smart-quote pairing, `span.code` detection, change-caret guarantee) |

### Substrate the guest must rebuild

Extraction is more than moving `src/lib/vim/` — the POC borrows from core:

- Capture-phase key listeners per window/iframe (the `src/content.ts`
  pattern) and a parser (vendor `keyseq`; Apache-2.0 with attribution).
- Mode machinery: the mode set, parser table, editor key policy
  (`parsers/editormodes.ts` semantics), status ring (own overlay, or the
  handshake's label field), suffix display.
- Config: `browser.storage.sync` plus an options page; no native messenger
  needed for v1; simple per-URL matching.
- Focus/target tracking: `focusin`/`focusout` plus shadow/iframe descent
  (start from `src/lib/dom.ts`'s `activeElement`).
- A mini-commandline for `/`/`?` search — or defer search to v2.
- Distribution: `web-ext` temporary install for personal use; AMO listing
  if shared.
- Not carried over: the commandline-frame integration and the `text.*`
  surface — those are Tridactyl's; the guest is a new surface. This
  consciously narrows `doc/editor-function-requirements.md` (written for
  `text.*`) to non-goals for v1.

### Open questions for the next agent

**Maintainer conversation (settle before building):**

1. Which interface is actually on offer: the generic claim/stand-down
   protocol (option B), `editorcmd` registration (option C), or an
   in-process module loader (plugin platform, §12-scale)? Pitch B as small
   and extension-agnostic.
2. Is the handshake acceptable as phased sub-50-line PRs (stand-down
   check; status label; docs), per `AGENTS.md`?
3. Would core also take the small generic editor fixes already flagged as
   self-contained upstream candidates (see "What moves where")?
4. Where should keymaps live long-term — guest config (B) or Tridactyl
   binds via an `editorcmd` bridge (C)? Decide by user demand; the bridge
   can be added on top of B later without breaking anything.
5. Guest mode label in Tridactyl's status ring (handshake field), or the
   guest's own overlay?

**Guest design:**

6. Is "works without Tridactyl at all" a product goal or incidental? It
   shapes config defaults and the status UI.
7. Claim protocol spec: event name and payloads, frame scoping, lifecycle
   (claim on editor focus, release on blur/mode exit), spoofing mitigation
   (gating setting?), version field.
8. Name for the extension/repo.
9. Config storage and import format (JSON in `browser.storage.sync`?
   rc-style text?); what a "profile" becomes in the guest (see the findings
   on §3.5).
10. `/`-search prompt: own mini-commandline, or defer to v2.
11. e2e rig: port fixtures; verify whether the rig can install two
    temporary add-ons — only needed if the claim fixture must test both
    sides; the page-listener variant may suffice (see the findings on §7).
12. Extraction sequencing and milestones; keep `feature/vim-edit` as the
    reference implementation.
13. Coexistence defaults in the setup rc: `unbindurl` for insert
    `<Escape>`/`<C-[>` (config.ts:226–227) — or rely on the claim
    protocol; pick one documented path.

**Required regardless of process boundary:**

14. The Phase 0 spike (§6), extended to the destructive chain per the
    findings. Do it first; its stop condition still applies: if Docs or
    Notion ignore the editing chain, do not build on that page.
15. §9's decisions 1–8 transfer to the guest with the same recommended
    defaults; record them as made once the guest lands.

## Near-term direction (2026-12-06): stay on the fork — two sites, two seams

**Decision taken after the option analysis above:** none of the big moves
yet. Stay on `feature/vim-edit`, keep the engine in-process, fix bugs and
add site compatibility as they come, and let real feature needs dictate any
interface design. The guest extension and the claim protocol remain the
recorded long-term direction; nothing below forecloses them — every piece is
shaped so that moving later is a file relocation, not a rewrite.

The next milestone: **make the editor work on Notion and Google Docs.**

### The two sites are different problems

- **Notion is a DOM-model site that stops at the block boundary.** Each
  block is an ordinary contenteditable with a real browser caret; the
  current command set should already work *within* a block (verify against
  real Notion). What fails is that `editorBlocks(e)` sees only the focused
  element, so the "document" is one block: `j`/`k` at a block boundary,
  `{`/`}`, `gg`/`G`, and block-wise `dd` decline or do the wrong thing.
  Notion needs **one seam: walk to the next editing unit when a motion hits
  the boundary.**
- **Docs is a key-only site.** The focused element is the hidden
  `.docs-texteventtarget-iframe` body, which contains no text, so every DOM
  command declines cleanly today (no corruption — nothing happens). Docs
  needs **one seam: on decline, press the equivalent key.** Spike update:
  that is the *default (canvas) mode*; with Docs' accessibility setting
  on, the hidden editable carries a real text mirror and the DOM commands
  work — see "Docs: two modes" below.

Two seams, two sites. No registry, no capability system, no new modes, no
config, no URL matching.

### The minimal shape

**`src/lib/vim/sites.ts`** — all site knowledge in one module:

```ts
interface SitePolicy {
    id: string
    /** Pure predicate on the resolved target element (per-target, not URL). */
    match(elem: HTMLElement): boolean
    /** Ordered editing units for multi-root editors (Notion). */
    units?(elem: HTMLElement): HTMLElement[] | null
    /** The DOM model is unusable here; keys are the only channel (Docs). */
    keyOnly?: boolean
    /** Overrides of the generic semantic→KeySpec table. */
    keys?: Partial<Record<SemanticKey, KeySpec[]>>   // KeySpec: §3.4
}
export const sitePolicies: SitePolicy[] = [notion, docs]
```

A const array iterated in order; the default (no policy matches) is today's
behaviour. DOM-based predicates keep Docs' comment boxes and Notion's
non-page inputs on the normal DOM path — no `seturl`, no settings.

**`src/lib/nativekeys/dispatch.ts`** — realm-aware key dispatch: events
constructed with `target.ownerDocument.defaultView.KeyboardEvent` (`view:`
included), legacy `keyCode`/`which` patched via `wrappedJSObject`,
keydown/keyup for control keys, keydown/keypress/keyup for printables,
sequences serialized per target with one tick between steps. Deliberately
**standalone (no `vim/` imports)** so it can later move into a guest
extension unchanged. Fix `keyfeed --page` to use it — a small, immediately
testable win (the current one dispatches to `document.activeElement` from
the content realm with no legacy codes). **2026-12-06 scope note:** this
module may shrink or defer — the only proven key consumer so far is
Notion's boundary arrows, which the production `dispatchSyntheticKey`
(`vim/dom.ts:539`) already covers modulo a keyup/modifier addition; and
the `wrappedJSObject` keyCode patch turned out unavailable on
page-realm-constructed events, so the full patching route needs
gdocs-vim's construction if ever required.

**Injection point 1 — unit navigation (Notion).** The motions already
return `false` at exactly the right places (`vim_motion` declines when
`blockMotionTarget` cannot move; the line moves decline at block ends). At
that decline, if the target's policy provides `units`, place the caret in
the neighbour unit using the existing block-local machinery — the
neighbour's text is readable with the same TreeWalker, so Vim's column
preservation is computable DOM-side and applied compare-then-write. One hook
yields `j`/`k` across blocks, `{`/`}` (units as paragraphs), `gg`/`G`.
No-op wherever `units` is null.

**Injection point 2 — key fallback on decline (Docs).** The router
(`src/content/vim.ts`) already applies per-command metadata (`CommandMeta`,
`src/lib/vim/commands.ts:19`) and sees success/failure. Add one optional
field:

```ts
/** Native-key equivalent for key-only targets, used when the DOM path declines. */
native?: SemanticKeyOp   // "forward_word" | "line_end" | "delete_char" | ...
```

Router rule: the command returned falsy **and** the target's policy is
`keyOnly` → resolve the semantic op through the (platform-aware,
site-overridable) key table → dispatch → treat dispatch-receipt as success
for the metadata, so mode transitions (`a` → insert) still happen. Both
conditions required: a transient decline on a normal textarea never sends
keys.

**Explicitly not built:** no new `ModeName`s, no controller/parser changes,
no messaging changes, no settings, no `:vimadapter` commands, no profiles,
no yield machinery. On both sites focus lands in an editable, so Tridactyl
sits in insert/input mode and neither the canvas collision nor the claim
protocol is needed for these two.

### Notion: paragraphs

First a real-Notion smoke test with the built add-on — much may already
work, since the layer was hardened against ProseMirror/Slack and blocks are
ordinary contenteditables. Expected broken: `j`/`k` at boundaries,
`{`/`}`, `gg`/`G`, block-wise `dd`.

The open mechanism is how to cross blocks; the spike decides between:

1. **Synthetic ArrowDown/Up at the boundary** — Notion implements
   cross-block movement in its own keydown handler and may act on untrusted
   events (Vimtion is prior art). Attractive: Notion's own
   column-preservation runs for free.
2. **DOM focus + caret write** — focus the next `[data-block-id]`'s
   contenteditable, compare-then-write the caret from block-local text. No
   trust in synthetic keys; needs React-focus verification.

Likely hybrid: arrows at boundaries (motion semantics belong to Notion),
DOM walks for `{`/`}`/`gg`/`G`. `dd` rides the existing page-first
principle: clear the block through `deleteRichSelection`, then one
Backspace at the start — Notion's own empty-block deletion removes the
block. Spike-verifiable in minutes.

Spike results (2026-12-06): the hybrid is confirmed, weighted toward keys —
synthetic ArrowDown crosses blocks, and native boundary moves preserve
the column, so boundary moves go by keys and Notion's column logic comes
free. Backspace at a non-empty block start merges, at an empty block start
deletes the block (so `dd` = clear + Backspace is confirmed); Enter at end
opens a new block; Ctrl+A is block-scoped; caret writes inside a block
stick (compare-then-write works). Selectors from the spike skeleton:
editing leaf `div[data-content-editable-leaf="true"]`, block ancestor
`[data-block-id].notion-selectable`. **Virtualization caveat:** blocks
live in `[data-virtual-item-slot]` / `data-index` wrappers — only rendered
blocks are in the DOM, so `gg`/`G` must clamp to the first/last rendered
unit (or decline), not assume the document's true ends. **Focus writes are
ambiguous:** programmatic `.focus()` on the next block reported
`focus stuck: false`, but that may be a React re-render moving focus to a
twin node — the block-id check (spike §3d) settles it. If focus writes are
truly dead, `{`/`}`/`gg`/`G` defer or go by keys; `j`/`k` boundary
crossing is unaffected either way. **Resolution lesson (latest probe):**
Notion's `document.activeElement` can be a `.whenContentEditable`
element with no `[data-block-id]` ancestor while the caret is live in a
block — `units()` must resolve the current unit from the **selection
anchor**, never from `activeElement`. This retroactively explains the
original `focused index: -1` probe failures. **Boundary mechanism
confirmed (spike §3e v3):** the selection-anchored ArrowDown with the
full event shape (`view`, `composed`, patched `keyCode`, plain
`new KeyboardEvent`) moved the caret to the next block — boundary moves
go by keys; focus writes remain only as an optional carrier for
`{`/`}`/`gg`/`G`.

### Docs: the accessibility mirror is the integration surface

Spike findings (2026-12-06, five rounds in, now grounded in prior art):
Docs' a11y mirror — the same surface Vim-For-Docs requires (screen
reader **and** Braille support) — is *the* integration surface, and a
complete write channel exists for it.

- **Accessibility mode on:** Docs maintains a readable DOM text mirror
  (`div[contenteditable=true] > p > span`) inside the hidden editable;
  the per-frame vim router (post-`dc725c2e`) resolves it, the block model
  reads it, and **motions already work with the add-on** (`h l j k $`;
  selection writes sync back to Docs' model).
- **The delete-family failure is diagnosed.** §2e proved `execCommand`
  edits the mirror but **never syncs** to the visible document — and
  Vim-For-Docs's source (`Greenstorm5417/Vim-For-Docs`, Apache-2.0, the
  extension the user tests with) explains the rest: it never uses
  `execCommand` as a primary edit path either. Its working write channel
  (adapt with attribution):
  - deletes: synthetic key events with **`keyCode`/`which` patched**
    (init dict plus `Object.defineProperties` in a try/catch), dispatched
    **after `focusEditor()`**, plus a MutationObserver/selectionchange
    confirmation with a required response;
  - inserts: synthetic **`beforeinput` with
    `inputType: "insertReplacementText"`, `data`, and a real
    `DataTransfer`** (text/plain), after focus and selection settling;
  - undo/redo and clipboard: **menu clicks** on Edit-menu items, with
    `execCommand` only as a construction-failure fallback;
  - event construction is plain `new KeyboardEvent` in the extension's
    own isolated world — no page-realm constructor gymnastics; the spike
    §4 realm saga was over-thought.
  The add-on's `x` fails because `dispatchSyntheticKey` sends keydown
  **without `keyCode`/`which` and without focus discipline** — Docs'
  editing pipeline ignores it, and `deleteRichSelection` falls through to
  the never-syncing `execCommand`. A small, identified fix — **verified
  by spike §2f: the delayed, `keyCode`-patched, focused Backspace
  deletes the character.** With the Backspace effective,
  `deleteRichSelection`'s existing page-first flow should consume and
  return before the `execCommand` fallthrough.
- **The mirror is windowed:** Docs materializes only a text window around
  the caret; whole-document reads (search, `gg`/`G` targets) need the
  select-all materialization trick (Vim-For-Docs does exactly this) or
  must decline. Caret-local reads are unaffected.
- **Default (canvas) mode:** no usable DOM (toggle-confirmed: with a11y
  off, all add-on motions decline). Unproven and now unneeded for the
  MVP: declare it unsupported, as Vim-For-Docs does.
- **Consequence for the dispatcher:** the key dispatch Docs needs is
  exactly the recipe above — extend `dispatchSyntheticKey` with
  `keyCode`/`which`, `view`, modifier keydowns and focus discipline,
  plus the beforeinput insert path. The dispatcher design (KeySpec,
  sequences, patching) now has a real consumer and a reference
  implementation.

The decline-driven fallback handles both without mode detection: try the
DOM path, fall back to keys on decline. The `docs` predicate runs inside
the iframe's own content script and is mode-independent —
`window.frameElement.classList.contains("docs-texteventtarget-iframe")`
(the top frame's `document.activeElement` while editing is the iframe
element itself; the target lives in the iframe's document). Recommended
setup: accessibility mode for the rich path (yank, visual, operators on
the mirror), keys covering default mode. The new machinery is one table:

| Vim | Keys | | Vim | Keys |
|---|---|---|---|---|
| `h`/`l` | Arrow keys | | `x`/`X` | Delete / Backspace |
| `j`/`k` | ArrowDown / ArrowUp | | `D` | Shift+End, Backspace |
| `w`/`b` | Ctrl+ArrowRight / Left | | `o`/`O` | End+Enter / Home+Enter |
| `0`/`^` | Home | | `u` | Ctrl+Z (Docs' own history) |
| `$` | End | | `gg`/`G` | Ctrl+Home / Ctrl+End |

MVP order (blast radius, per the review findings): motions ship first, then
`x`/`X`, then `D`/`o`/`O` after the spike confirms the destructive chain.
Deferred until proven: `dd`/`yy`/`V`/`p` — linewise ops without readback are
approximations. Dividend: every edit goes through keys Docs itself
consumes, so **undo integrates with Docs' own history for free** — the same
property that made page-first deletion work on Jira.

### Refactor-readiness rules

1. All site knowledge lives in `sites.ts`. Grep rule: no
   `notion`/`docs`/`.kix-`/`data-block-id` literals outside `sites.ts`
   and the spike notes. Compat fixes land in `sites.ts` or the shared
   helpers (`caretPoint`, `deleteRichSelection`) — never in command bodies
   (review doc principle 7).
2. `sites.ts` is the embryo of the future adapter: its shape is a subset
   of §3.1's `EditorAdapter`. When a third site justifies generalization,
   wrap the array in a registry; do not redesign.
3. The dispatcher is standalone and moves unchanged if the engine is ever
   extracted (see "Direction change").
4. Both seams fire only on (policy match ∧ decline), so every step is
   verifiably behaviour-neutral off the two sites; the existing sweep stays
   green by construction.

### Steps (finalized after the spike, 2026-12-06)

1. **Spikes — complete.** All facts recorded in
   `doc/editor-adapters/site-spikes.md` §0 and §7: Docs' write channel is
   the Vim-For-Docs recipe (keys with `keyCode`/`which` + focus for
   deletes; `beforeinput` + `DataTransfer` for inserts; menu clicks for
   undo/clipboard; the mirror is windowed); Notion boundary moves are
   selection-anchored keys; units resolve from the selection anchor.
2. **Dispatcher upgrade** — extend the production `dispatchSyntheticKey`
   (`vim/dom.ts:539`): `keyCode`/`which` patch (init dict plus
   `Object.defineProperties` in a try/catch), `view`, keyup pairing,
   modifier keydowns, focus discipline for hidden-editor targets; then
   the `beforeinput insertReplacementText` + `DataTransfer` insert helper.
   Adapt Vim-For-Docs's Apache-2.0 recipe with attribution. The
   `keyfeed --page` fix rides along.
3. **`sites.ts` with `docs`** — the a11y-mirror predicate
   (`frameElement.classList.contains("docs-texteventtarget-iframe")`,
   in-frame) and the delete family routed through the upgraded dispatch:
   with the Backspace now effective, `deleteRichSelection`'s existing
   page-first flow should consume and return before the `execCommand`
   fallthrough. Verify `x`/`X`/`D`/`dd` on a real Doc (the §5 smoke
   list).
4. **`sites.ts` with `notion`** — the unit-walk seam: at motion decline,
   dispatch ArrowDown/Up to the selection-anchored target; unit walks
   (`{`/`}`/`gg`/`G`) over `[data-block-id]`, selection-anchored,
   clamped to rendered blocks; `dd` = clear + Backspace-at-start. Add
   the multi-block hostile fixture (several contenteditables behind a
   page-level boundary controller whose handler insists on the full
   event shape, like Notion's) + a real-Notion manual pass.
5. **Sequenced after the core** — Docs inserts (`o`/`O`, typing after
   `c`) via the beforeinput path; undo/redo via menu clicks;
   whole-document reads via select-all materialization (search, `gg`/`G`
   targets on Docs); a Docs-like hostile fixture whose mirror handler
   insists on patched `keyCode` — it would have caught the original
   bug.

### Open questions

**Spike complete (2026-12-06).** All mechanism questions are answered:
Docs' delete channel is confirmed (§2f: the delayed, `keyCode`-patched,
focused Backspace deletes — so the add-on's fix is exactly the event
shape plus focus discipline), and Notion's boundary moves go by keys
(§3e v3: selection-anchored target + full event shape moves the caret
across blocks). Remaining items — none of them gates the first
implementation steps:

- Docs inserts (`beforeinput insertReplacementText` + `DataTransfer`)
  are sourced from Vim-For-Docs's working code but not yet
  user-verified; the implementation pass on a real Doc verifies them.
- `{`/`}`/`gg`/`G` on Notion: pick the carrier during implementation
  (repeated boundary keys, or DOM focus writes re-tested against the
  hostile fixture); unit walks clamp to rendered blocks either way.
- Undo/redo on Docs: the menu-click route (prior art); sequence after
  the core edits.
- Whole-document reads on Docs (search, `gg`/`G` targets): the mirror is
  windowed; use the select-all materialization trick or decline.
- Both a11y settings confirmed enabled (screen reader **and** Braille)?
- Counts, fallback mode transitions on dispatch-receipt, and
  visual-mode-on-keys sequencing: deferred with the dispatcher work.

## 0. TL;DR

> 2026-12-06: superseded in part by the "Direction change" section above —
> Tridactyl keeps only the claim protocol; everything listed below moves
> into the guest extension.

Build the **adapter seam** before adding more site-specific behaviour.

Tridactyl core keeps:

- modes, parser, key bindings, command registry,
- the Vim command library (motions/operators/text objects),
- a small, stable `EditorTarget` / `EditorAdapter` interface,
- an adapter registry with capability gating and per-URL `yield`,
- a native-key dispatcher for editors that expose no usable DOM text model.

Site support becomes:

1. a declarative profile (JSON) where possible,
2. a small JS adapter for hidden iframes/canvas/multi-root editors,
3. a built-in adapter only once it is stable and broadly useful.

Dedicated extensions (gdocs-vim, Vim-For-Docs, Vimtion, …) are supported
first-class through `vimadapter yield`: Tridactyl stops intercepting keys on
that URL and the dedicated extension handles the site.

The Vim library stays in core for this plan. Moving it to user space is a
separate decision with a much larger API/loader cost (section 12).

## 1. Goals and non-goals

### Goals

- Introduce a stable seam between Vim commands and editor surfaces.
- Make site support a plugin/profile, not new branches in every `vim.*`
  command.
- Add a generic **native-key adapter** that maps Vim commands to native keys
  and dispatches them to the focused editor. No text readback.
- Add per-URL adapter selection, capability reporting, and `yield`.
- Allow users to contribute declarative profiles without rebuilding the
  extension.
- Keep existing `vim.*` behaviour unchanged for DOM editors (Jira, Slack,
  Discord, inputs, textareas, single-root contenteditables).
- Make it possible to move the Vim library to a companion extension later
  without rewriting site adapters.

### Non-goals

- Full Vim parity in native-key mode.
- Site-specific feature work (Docs/Notion) before the seam exists.
- Auto-detecting dedicated extensions. Isolated worlds make reliable detection
  impractical; configuration is explicit.
- Moving the Vim library into `tridactylrc` in this plan.
- Upstream PR packaging. `AGENTS.md` limits the first PR to <50 lines and
  forbids submitting local e2e tests; this framework is far larger.

### Definition of done

> 2026-12-06: superseded for current work — see "Near-term direction
> (2026-12-06)". The near-term deliverables are only: the native-key
> dispatcher, `src/lib/vim/sites.ts` with `docs` and `notion` policies,
> the two seams, and their fixtures. Everything else below (adapter
> registry, `:vimadapter` commands, profiles, yield machinery) stays
> deferred with the decoupling track.

- Existing editor/Vim unit and e2e suites are green.
- `DomAdapter` is selected by default for editable fields and preserves all
  current behaviour.
- `NativeKeyAdapter` can be enabled per URL and moves the caret on a local
  fixture and on real Google Docs/Notion (see section 10).
- `:vimadapter list|current|reload|yield|auto|native|none` work.
- A user JSON profile can be added from a config directory and selected
  without rebuilding.
- A mock "dedicated extension" receives keys when Tridactyl is yielded.
- User-facing docs explain how to add a site and how to coexist with
  gdocs-vim, Vim-For-Docs, and Vimtion.

## 2. Current state

| File | Role | Change expected |
|---|---|---|
| `src/content/vim.ts` | `vim.*` router. Resolves `DOM.getLastUsedInput()`, owns the unnamed register, applies command metadata and mode transitions. | Resolve through the adapter registry; keep a legacy DOM path. |
| `src/background/vim.ts` | Remote proxy for `vim.*` over `editorfn_vim`. | Keep; mirror for `native.*` or generalize the proxy. |
| `src/lib/vim/commands.ts` | `vim.*` command surface and metadata. | Keep; add capability metadata / command-to-capability map. |
| `src/lib/vim/dom.ts` | DOM block model, caret mapping, page-first deletion. | Becomes the implementation behind `DomAdapter`; expose root resolution. |
| `src/lib/vim/motion.ts`, `edit.ts`, `visual.ts`, `operator.ts`, `put.ts`, `yank.ts`, `history.ts`, `search.ts`, `find.ts`, `indent.ts` | Vim commands, all taking `HTMLElement`. | Keep signatures initially; migrate to `EditorTarget` incrementally. |
| `src/lib/vim/modes.ts` | `editorFieldModes`, status helpers, key policy, default maps. | Add native modes/status; keep policy shared. |
| `src/content/controller_content.ts` | Parser table keyed by `ModeName`; mode auto-switching. | Add native modes/parsers; keep capability/mode policy in modules. |
| `src/content/state_content.ts` | `ModeName`. | Add `native`, `nativevisual`, `nativevisualline`. |
| `src/lib/config.ts` | Settings and default maps. | Add adapter/native settings; default maps. |
| `src/content.ts` | Key listeners, iframe listeners, status indicator. | Add native mode labels; ensure iframe/active-element handling feeds target resolution. |
| `contrib/vim-edit.rc` | Opt-in input-mode binds for the POC. | Keep unchanged; add `contrib/native-keys.rc` separately. |
| `src/excmds.ts` | Ex command surface. | Add `vimadapter` commands (backed by content/background messages). |
| `e2e_tests/editor_*`, `vim_*` | Local behaviour net. | Add native/adapter fixtures; keep existing suites green. |

Current assumptions that cause site-specific pain:

- `vim.*` commands receive `DOM.getLastUsedInput()` (the focused editable).
- Commands branch on `e.isContentEditable` or input/textarea.
- The block model enumerates descendants of that element, so a multi-root
  editor (Notion) looks like a one-block document.
- There is no adapter selection, capability reporting, or yield.
- Site-specific behaviour currently lives in `bindurl`/`rc` snippets and in
  comments, not in a framework.

## 3. Target architecture

```
┌──────────────────────────────────────────────────────────────┐
│ Tridactyl core                                               │
│                                                              │
│  key parser / modes / command registry                       │
│  EditorContext → AdapterRegistry → EditorTarget              │
│  native key dispatcher   capability gating   per-URL config  │
│  yield handling          mode indicator      diagnostics     │
└──────────────────────────────┬───────────────────────────────┘
                               │
        ┌──────────────────────┼───────────────────────────┐
        │                      │                           │
   DomAdapter            NativeKeyAdapter            User adapters
 (existing vim.*)       (generic fallback)       (profiles, later JS)
        │                      │                           │
   input/textarea       Google Docs, unknown       Notion, Docs, sites
   single-root          canvas/key-only editors
   contenteditable
```

The Vim command layer consumes capabilities, not site assumptions. A command
that needs text access is unavailable on a key-only adapter; it consumes the
key and declines cleanly instead of corrupting state or stranding a mode.

### 3.1 Interfaces

These are illustrative TypeScript shapes, not final signatures. Keep the API
small and versioned.

```ts
// src/lib/editor/types.ts

export interface EditorContext {
    url: URL
    doc: Document
    /** Deep active element: shadow DOM and same-origin iframes included. */
    activeElement: HTMLElement | null
}

export interface EditorCapabilities {
    /** Can read text and caret as a document model. */
    text: boolean
    /** Can set the caret to a text offset. */
    absoluteCaret: boolean
    /** Can set/read a selection. */
    selection: boolean
    /** Can perform structural edits (blocks, paragraphs, lists). */
    structuralEdit: boolean
    /** Can dispatch trusted-looking native key sequences. */
    nativeKeys: boolean
    /** Can read/write the clipboard through page events. */
    clipboard: boolean
    /** Has a block/line model beyond a single field. */
    blocks: boolean
    /** Focused editable and model root can differ (e.g. Notion). */
    multiRoot: boolean
}

export interface EditorTarget {
    adapterId: string
    doc: Document
    window: Window
    /** Focused editable element, if any. Kept for legacy DOM commands. */
    element: HTMLElement | null
    /** Model root used for block enumeration, if different from element. */
    root: HTMLElement | null
    capabilities: EditorCapabilities

    // Optional primitives. Adapters implement what they can.
    read?(): EditorText | null
    caret?(): EditorCaret | null
    setCaret?(caret: EditorCaret): boolean
    select?(range: EditorRange): boolean
    edit?(edit: EditorEdit): boolean | Promise<boolean>
    press?(keys: KeySpec[]): Promise<boolean>
    focus?(): void

    /** For diagnostics only. */
    describe?(): Record<string, unknown>
}

export interface EditorAdapter {
    id: string
    apiVersion: 1
    priority?: number
    match(ctx: EditorContext): boolean
    create(ctx: EditorContext): EditorTarget | null
    /** Optional: a dedicated extension is a better fit for this site. */
    recommendedAlternative?: string
}
```

Transitional rule: existing `vim.*` commands keep taking `HTMLElement` until
their module is migrated. `content/vim.ts` passes `target.element` for DOM
adapters. New native commands use `target.press()`. This avoids a risky
big-bang refactor while still establishing the seam.

### 3.2 Capability gating

Add one command metadata map:

```ts
// src/lib/editor/capabilities.ts
export const commandCapabilities: Record<string, (keyof EditorCapabilities)[]> = {
    // existing vim.* commands
    "vim.motion": ["text"],
    "vim.delete_line": ["text", "structuralEdit"],
    "vim.visual_select": ["text", "selection"],
    // native.* commands
    "native.motion": ["nativeKeys"],
    "native.delete_line": ["nativeKeys"],
    // ...
}
```

Rules:

- A command whose required capability is missing is not offered by the mode's
  command surface (or declines before touching the page).
- Declining consumes the key but does not change mode and does not throw.
- The mode indicator may show a short reason in `:vimadapter current`, not in
  the status ring.
- Capabilities are per-target, not per-URL: Docs may be key-only while a form
  field on Docs is a normal DOM input.

Suggested capabilities:

| Adapter | text | absoluteCaret | selection | structuralEdit | nativeKeys | clipboard | blocks | multiRoot |
|---|---|---|---|---|---|---|---|---|
| `dom` (input/textarea/single contenteditable) | yes | yes | yes | yes | yes* | yes | yes | no |
| `native` (generic) | no | no | via keys | via keys | yes | optional | no | no |
| `docs` | no | no | via keys | via keys | yes | optional | no | no |
| `notion` | yes | within block | yes | via keys | yes | optional | yes | yes |
| `yield` | no | no | no | no | no | no | no | no |

\* DOM adapters can dispatch native keys, but this plan uses them only where a
DOM operation is impossible.

### 3.3 Adapter registry

```ts
export class AdapterRegistry {
    register(adapter: EditorAdapter): void
    resolve(ctx: EditorContext): EditorTarget | null
    list(): EditorAdapter[]
    current(): { adapter: string; target: EditorTarget | null; yielded: boolean }
}
```

Resolution order (proposed):

1. **User override** from `vimadapter`/`seturl`: `none`/`yield`, or a specific
   adapter id.
2. **User adapters** (highest priority first) matching the URL/target.
3. **Built-in site adapters** (Docs, Notion) — later phases.
4. **NativeKeyAdapter** if the URL is in `vimadapternativeurls`.
5. **DomAdapter** if the active element is editable.
6. **Yield/pass-through** if none match.

`yield` is a real adapter/target state: Tridactyl must not enter input/native
mode and must not consume keys. See section 8.

Error handling:

- `match`/`create` exceptions are logged and treated as non-matches.
- `press`/`read`/`select` exceptions are caught by the router; the key is
  consumed and the mode stays usable.
- Never let an adapter throw into the controller loop.

### 3.4 Native key dispatcher

Location: `src/lib/nativekeys/`.

```ts
export interface KeySpec {
    key: string          // "ArrowLeft", "Home", "z", ...
    code: string         // "ArrowLeft", "Home", "KeyZ", ...
    keyCode?: number
    which?: number
    ctrl?: boolean
    alt?: boolean
    shift?: boolean
    meta?: boolean
    type?: "keydown" | "keypress" | "keyup"  // optional explicit type
}

export function resolveKeyTarget(ctx: EditorContext): HTMLElement | null
export async function dispatchSequence(
    target: HTMLElement,
    keys: KeySpec[],
): Promise<boolean>
```

`resolveKeyTarget`:

- Use `DOM.activeElement()` (already descends into shadow DOM and same-origin
  iframes).
- If the active element is inside `.docs-texteventtarget-iframe`, resolve its
  `contentDocument.activeElement` or `body`.
- If the active element is a normal input/textarea/contenteditable, use it.
- If the active element is an inaccessible iframe or `body`, decline.
- Never guess a target when focus is lost; a key sent to the wrong element is
  worse than a declined command.

`dispatchSequence`:

- Construct events with `target.ownerDocument.defaultView.KeyboardEvent`, so
  Google Docs sees the iframe realm's constructor and `view`.
- Set `key`, `code`, legacy `keyCode`/`which` (patch via `wrappedJSObject` if
  Firefox ignores the init dict), modifiers, `bubbles: true`,
  `cancelable: true`, `composed: true`, `view: win`.
- `keydown` + `keyup` for control keys.
- `keydown` + `keypress` + `keyup` for printable keys. Native motions mostly
  use control keys; printable keys are needed for paste/copy fallbacks.
- Do not send `keypress` for navigation/control keys: browsers never do, and
  some editors insert ASCII (ArrowUp = `&`, Tab = `\t`, etc.).
- Serialize sequences per target. Yield a tick (`setTimeout(0)` or one
  `requestAnimationFrame`) between steps when a command combines keys, so
  Docs/React can process the previous step. Single-key motions do not need a
  wait.
- Return `true` if at least one event was dispatched; do not claim success
  based on the page's response (no readback).

The dispatcher is shared by:

- `native.*` commands,
- a fixed `keyfeed --page` (deep target, correct realm, full sequences),
- any future adapter's `press()`.

Borrowing: gdocs-vim's MIT `driver.js`/`editor.js` already solve the Docs
iframe target, event realm, platform word/line keys, and synthetic copy/paste.
Adapt that logic with attribution instead of re-deriving it. Do not copy
untraceable code from unlicensed projects.

### 3.5 Profiles

A profile is data. JSON is proposed as the first format; TOML/JS can follow if
needed.

```json
{
  "apiVersion": 1,
  "id": "example",
  "match": "^https://example\\.com/",
  "target": "activeElement",
  "capabilities": ["text", "selection", "nativeKeys"],
  "keys": {
    "wordForward": [{ "key": "ArrowRight", "code": "ArrowRight", "keyCode": 39, "ctrl": true }],
    "wordBackward": [{ "key": "ArrowLeft", "code": "ArrowLeft", "keyCode": 37, "ctrl": true }],
    "lineStart": [{ "key": "Home", "code": "Home", "keyCode": 36 }],
    "lineEnd": [{ "key": "End", "code": "End", "keyCode": 35 }],
    "docStart": [{ "key": "Home", "code": "Home", "keyCode": 36, "ctrl": true }],
    "docEnd": [{ "key": "End", "code": "End", "keyCode": 35, "ctrl": true }]
  },
  "binds": {
    "input": {
      "j": "native.next_line",
      "k": "native.previous_line",
      "gg": "native.document_start",
      "G": "native.document_end"
    }
  },
  "recommendedAlternative": "A dedicated extension for this site, if installed"
}
```

Profile rules:

- `match` is a URL regex (same style as `bindurl`/`seturl`).
- `target` is a small enum: `activeElement`, `selector:<css>`, or a named
  resolver implemented by core (`docs`, `notion`).
- `keys` override the generic profile for semantic operations.
- `binds` are optional mode → key → command overrides; they are applied after
  the user's own binds and can be overridden by the user.
- `recommendedAlternative` is advisory only; never auto-detect.
- Unknown fields are ignored with a warning; invalid profiles are logged and
  skipped, never fatal.
- Profiles cannot execute code. JS adapters are a separate opt-in level.

### 3.6 Modes and commands

Modes:

- `native` — normal-ish fallback. Maps basic motions/edits to native keys.
- `nativevisual` — character-wise visual via Shift+arrow keys.
- `nativevisualline` — line/block-wise visual where the page supports it.

Mode entry/exit (proposed):

- `Esc` in `insert` → `native` (only on URLs/adapters where native is enabled).
- `i`/`a`/`I`/`A` in `native` → `insert` after the corresponding native motion.
- `Esc` in `native` → `insert` (keep focus; the user can type).
- `v`/`V` → visual modes; `Esc` → `native`.
- A second `Esc`/`<C-[>` may blur/leave the field; make that a user bind, not a
  default, so coexistence stays easy.

Parser:

- Add entries in `src/content/controller_content.ts`:
  - `native: keys => generic.parser("nativemaps", keys, true)`
  - `nativevisual: ...`
  - `nativevisualline: ...`
- Add a wrapper like `src/parsers/editormodes.ts` to swallow unmapped printable
  keys when `nativeblockunmapped` is true; pass navigation/control keys through
  so page shortcuts still work.
- Counts: `isCountAware()` can be true for native; repeat the key sequence N
  times. Counts are cheap and useful even without readback.

Commands:

- Add a `native.*` namespace (do not overload `vim.*`):
  - `native.motion <left|right|up|down|word_forward|word_backward|line_start|line_end|doc_start|doc_end|page_up|page_down>`
  - `native.forward_char`, `native.backward_char`, `native.next_line`,
    `native.previous_line`, `native.forward_word`, `native.backward_word`
  - `native.insert_before`, `native.append`, `native.insert_line_start`,
    `native.insert_line_end`, `native.open_below`, `native.open_above`
  - `native.delete_char`, `native.delete_backward_char`,
    `native.delete_to_line_end`, `native.delete_line`
  - `native.visual_start`, `native.visual_line_start`,
    `native.visual_delete`, `native.visual_change`, `native.visual_yank`
  - `native.undo`, `native.redo`
  - `native.keys <keyseq>` — raw escape hatch for profiles/users.
- Add `src/content/native.ts` (router) and `src/background/native.ts` (proxy),
  mirroring `content/vim.ts`/`background/vim.ts`.
- Add `editorfn_native` to the message-name union in `src/lib/messaging.ts`
  (or generalize the existing proxies into a helper).

Mode display:

- Add the native modes to the field-mode list so the controller does not
  auto-switch to `insert`.
- Update `effectiveEditorMode`/status labels to show `NATIVE` / `NATIVE VISUAL`
  so users do not expect full Vim.
- Add theme classes or reuse the `normal`/`visual` colours initially; the text
  label is the important part.

### 3.7 Config and ex commands

Proposed settings (names can change during implementation):

```ts
// Adapter selection. "auto" keeps DomAdapter for editable fields and uses
// native only where configured.
vimadapter: "auto" | "none" | string = "auto"

// URLs where the generic NativeKeyAdapter may be used.
vimadapternativeurls: string[] = []

// URLs where Tridactyl must yield to another extension.
vimadapteryieldurls: string[] = []

// Allow loading local JS adapters. Off by default; declarative profiles do
// not need it.
vimadapterjs: "true" | "false" = "false"

// Directory for user profiles/adapters, loaded via the native messenger.
vimadapterpath: string = "~/.config/tridactyl/adapters"

// Swallow unmapped printable keys in native mode so they do not type into
// the page. Navigation/control keys still pass through.
nativeblockunmapped: "true" | "false" = "true"
```

Ex commands:

- `:vimadapter` — show current URL, active target, adapter id, capabilities,
  yielded state, and recommended alternative.
- `:vimadapter list` — built-in and user adapters/profiles.
- `:vimadapter current` — diagnostics for the current tab.
- `:vimadapter reload` — re-read user profiles and re-resolve.
- `:vimadapter yield` / `:vimadapter auto` — toggle pass-through for the
  current URL (session; persist with `seturl`).
- `:vimadapter native` / `:vimadapter none` — force a backend for the current
  URL (session; persist with `seturl`).
- `:vimadapter source <path>` — load a JSON profile from a local file via the
  native messenger.
- `:vimadapter remove <id>` — remove a user profile.
- Later: `:vimadapter sourcejs <path>` under `vimadapterjs true`.

Per-URL overrides use existing `seturl`:

```vim
seturl docs.google.com vimadapter none
seturl notion.so vimadapter native
```

Storage:

- Built-in profiles are TypeScript/JSON modules in the bundle.
- User profiles live in `vimadapterpath` and are loaded at startup if the
  native messenger is available; otherwise `:vimadapter source` is manual.
- Profiles are also stored in a config/state object so they survive reloads
  without the messenger. Decide during implementation; keep one source of
  truth.

### 3.8 User contribution workflow

Level 1 — declarative profile (no code):

1. Run `:vimadapter current` on the site; note the active target and
   capabilities.
2. Copy `doc/editor-adapters/_template.json`.
3. Set `match`, `target`, `capabilities`, and any `keys` overrides.
4. Save into `vimadapterpath`, or `:vimadapter source <path>`.
5. `:vimadapter reload`, then `:vimadapter current`.
6. Add `binds`/`bindurl` for the keys the site should use.
7. Add a local fixture; run the e2e suite.
8. Share the profile in the adapter repo or keep it local.

Level 2 — JS adapter (only when data cannot express the site):

- Exports an `EditorAdapter` factory; uses `press`, `read`, `select`, `focus`.
- Loaded from local files only, opt-in with `vimadapterjs true`.
- Runs with page privileges; document the trust model.
- Must catch errors and decline rather than mutate unknown state.

Level 3 — built-in adapter:

- Only for stable, broadly useful surfaces.
- Must have local fixtures and a documented manual test.
- Upstream `AGENTS.md` constraints apply.

Provide:

- `doc/editor-adapters/README.md` (how to write a profile/adapter).
- `doc/editor-adapters/_template.json`.
- Example profiles for Docs, Notion, a plain textarea, and a fake canvas site.
- A shared adapter repo is optional; core should not auto-fetch remote code.

## 4. Coexistence with dedicated extensions

This is a first-class feature, not a docs afterthought.

### Semantics

- `vimadapter none` / `:vimadapter yield` means: Tridactyl does not enter
  `input` or `native` mode on this URL, does not consume Vim keys, and lets the
  page/dedicated extension receive keys normally.
- Tridactyl remains in `insert` mode for editable fields and passes keys.
- The user must unbind Tridactyl's insert-mode `Escape`/`<C-[>` for the site;
  otherwise Tridactyl steals Escape before the dedicated extension sees it.
- No auto-detection of other extensions. Isolated worlds and DOM changes make
  it unreliable; explicit config is honest.
- `:vimadapter current` prints the configured alternative and whether Tridactyl
  is yielded.

### Documented snippets

Google Docs + gdocs-vim:

```vim
seturl docs.google.com vimadapter none
unbindurl docs\.google\.com/document --mode=insert <Escape>
unbindurl docs\.google\.com/document --mode=insert <C-[>
" Optional, per gdocs-vim's README:
bindurl docs\.google\.com/document gi js document.dispatchEvent(new CustomEvent('gdocs-vim:focus'))
```

Google Docs + Vim-For-Docs:

```vim
seturl docs.google.com vimadapter none
unbindurl docs\.google\.com/document --mode=insert <Escape>
unbindurl docs\.google\.com/document --mode=insert <C-[>
```

Notion + Vimtion:

```vim
seturl notion.so vimadapter none
unbindurl notion\.so --mode=insert <Escape>
unbindurl notion\.so --mode=insert <C-[>
```

Adjust the URL patterns to the user's actual `seturl` matching. These snippets
belong in `doc/editor-adapters/coexistence.md` and in comments in
`contrib/native-keys.rc`.

### Tests

- A local "yield" fixture with two content scripts/listeners: a mock dedicated
  extension and Tridactyl. Assert that in yield mode the mock receives the
  keys and Tridactyl does not change mode.
- Manual tests with gdocs-vim/Vimtion are documented in the handover, since
  they require a logged-in browser.

## 5. Native command surface (MVP)

All native commands operate on the resolved `EditorTarget` and dispatch key
sequences. No text readback.

| Vim key | Native command | Generic sequence | Notes |
|---|---|---|---|
| `h` | `native.backward_char` | `ArrowLeft` | |
| `l` | `native.forward_char` | `ArrowRight` | |
| `j` | `native.next_line` | `ArrowDown` | |
| `k` | `native.previous_line` | `ArrowUp` | |
| `w` | `native.forward_word` | `Ctrl+ArrowRight` | profile may use Alt on macOS |
| `b` | `native.backward_word` | `Ctrl+ArrowLeft` | profile may use Alt on macOS |
| `0`/`^` | `native.motion line_start` | `Home` | `^` is approximate |
| `$` | `native.motion line_end` | `End` | |
| `gg` | `native.motion document_start` | `Ctrl+Home` | profile may use Cmd+Up |
| `G` | `native.motion document_end` | `Ctrl+End` | profile may use Cmd+Down |
| `C-u`/`C-d` | `native.motion page_up/page_down` | `PageUp`/`PageDown` | |
| `i` | `native.insert_before` | `mode insert` | |
| `a` | `native.append` | `ArrowRight` then `mode insert` | |
| `I` | `native.insert_line_start` | `Home` then `mode insert` | |
| `A` | `native.insert_line_end` | `End` then `mode insert` | |
| `o` | `native.open_below` | `End`, `Enter`, `mode insert` | |
| `O` | `native.open_above` | `Home`, `Enter`, `ArrowUp`, `mode insert` | |
| `x` | `native.delete_char` | `Delete` | |
| `X` | `native.delete_backward_char` | `Backspace` | |
| `D` | `native.delete_to_line_end` | `Shift+End`, `Backspace` | |
| `v` | `native.visual_start` | `mode nativevisual` | |
| visual `h/j/k/l/w/b` | `native.visual_motion` | `Shift+Arrow…` | page owns selection |
| visual `d`/`x` | `native.visual_delete` | `Backspace` | |
| visual `c` | `native.visual_change` | `Backspace` then `mode insert` | |
| visual `y` | `native.visual_yank` | `Ctrl+C` | system clipboard only |
| `u` | `native.undo` | `Ctrl+Z` | page-dependent |
| `C-r` | `native.redo` | `Ctrl+Y` / `Ctrl+Shift+Z` | profile-dependent |

Deferred until the seam and channel are proven:

- `dd`, `yy`, `V` linewise on arbitrary editors.
- `p`/`P` (needs synthetic paste/page-context handling on Docs).
- counts (easy; add once the parser passes them).
- `e`/`ge` (approximate).
- text objects, search, registers, macros, dot-repeat.

## 6. Implementation phases

Each phase must leave the tree buildable and the existing editor/Vim e2e sweep
green. Use the validation loop in
`doc/editor-poc-architecture-review.md` §8.1.

### Phase 0 — spike the native-key channel (do this first)

Goal: prove Firefox can drive Docs and Notion with synthetic keys before
building the framework.

Steps:

1. On a real Google Doc, from the page/console or a temporary content script:
   - find `.docs-texteventtarget-iframe`,
   - dispatch `Ctrl+ArrowRight`, `Home`, `End`, `ArrowDown` with
     `iframe.contentWindow.KeyboardEvent`, `view: iframe.contentWindow`,
     `keyCode`/`which`,
   - watch `.kix-cursor-caret` geometry.
2. On a real Notion page:
   - focus a text block,
   - dispatch `ArrowDown` at a block boundary and `Ctrl+ArrowRight`,
   - watch focus/DOM selection and the block id.
3. Repeat with `new KeyboardEvent` from the top window to confirm what fails.
4. Record exact steps, OS, browser version, and whether it works.

Acceptance:

- Docs caret moves for at least `ArrowLeft/Right/Up/Down`, `Home/End`.
- Notion caret/focus moves for `ArrowDown` and word motion.
- If either fails, stop and reassess; do not build a fallback for a page that
  ignores it.

Deliverable: a short note appended to this document or a new
`doc/editor-adapters/spike.md` with the observed behaviour.

### Phase 1 — seam without behaviour change

Goal: introduce `EditorContext`/`EditorTarget`/`EditorAdapter` and a
`DomAdapter` that reproduces current behaviour.

Steps:

1. Add `src/lib/editor/types.ts` with the interfaces from section 3.1.
2. Add `src/lib/editor/registry.ts` with registration/resolution and `yield`.
3. Add `src/lib/editor/dom-adapter.ts`:
   - `match`: active element is editable (`DOM.isTextEditable`).
   - `create`: `element = DOM.getLastUsedInput()`, `root = element`.
   - `capabilities`: text/selection/structuralEdit/blocks/nativeKeys true.
4. Add a `resolveTarget()` helper used by `content/vim.ts`.
5. Change `content/vim.ts` to resolve a target and pass `target.element` to
   the existing `vim.*` commands. Do not change command bodies yet.
6. Add `:vimadapter current` (or a debug log) reporting the selected adapter
   and capabilities.
7. Add unit tests for registry resolution and DomAdapter matching.

Acceptance:

- All existing unit/e2e tests pass unchanged.
- `:vimadapter current` reports `dom` for a textarea/contenteditable.
- No site-specific behaviour has been added.

### Phase 2 — native dispatcher and native mode

Goal: a generic native-key backend with a minimal command set.

Steps:

1. Add `src/lib/nativekeys/dispatch.ts` (target resolution + sequence
   dispatch).
2. Add `src/lib/nativekeys/profiles.ts`:
   - generic Linux/Windows and macOS mappings,
   - `docs` target resolver/profile,
   - placeholder `notion` profile (generic keys).
3. Fix `keyfeed --page` to use the dispatcher (deep target, realm, sequences).
4. Add `native`/`nativevisual`/`nativevisualline` to `ModeName`.
5. Add parser entries and a native-mode wrapper for block/pass-through policy.
6. Add `native.*` commands and metadata (section 5 MVP).
7. Add `src/content/native.ts` and `src/background/native.ts` proxies.
8. Add `contrib/native-keys.rc` with opt-in URL binds.
9. Add `nativeblockunmapped` config and `vimadapternativeurls`.

Acceptance:

- A local textarea/contenteditable fixture moves its caret for
  `h/j/k/l/w/b/0/$/gg/G`.
- A Docs-like hidden-iframe fixture only accepts events built from the iframe
  realm; native mode moves the fake caret.
- Unmapped printable keys are swallowed; navigation/control keys pass through.
- Existing DOM/Vim e2e is green.
- No Docs/Notion-specific code in the command bodies.

### Phase 3 — adapter config, capability gating, yield

Goal: users can choose an adapter per URL and yield to dedicated extensions.

Steps:

1. Add `vimadapter`, `vimadapteryieldurls`, `vimadapterjs`,
   `vimadapterpath` config.
2. Add `:vimadapter list|current|reload|yield|auto|native|none`.
3. Implement `yield`:
   - controller does not auto-enter input/native on yielded URLs;
   - Tridactyl stays in insert and passes keys;
   - status indicator shows insert (or a subtle yielded state).
4. Add capability gating to command dispatch (section 3.2).
5. Add native modes to the field-mode/status lists and theme.
6. Add a mock-dedicated-extension fixture and an e2e test for yield.
7. Document the gdocs-vim/Vim-For-Docs/Vimtion snippets.

Acceptance:

- `seturl <site> vimadapter none` makes Tridactyl pass keys; the mock extension
  receives them.
- `:vimadapter current` explains the decision.
- A command that needs `text` is not run on a native-only target; the key is
  consumed without a mode change.
- Existing suites green.

### Phase 4 — user declarative profiles

Goal: users add a site without rebuilding.

Steps:

1. Define the JSON profile schema and validation (section 3.5).
2. Add `:vimadapter source/list/remove/reload`.
3. Load `vimadapterpath` at startup (native messenger; no remote fetch).
4. Apply profile `keys` overrides to the native dispatcher and `binds` to the
   mode maps, with user binds taking precedence.
5. Add example profiles:
   - plain textarea,
   - Docs-like hidden iframe (target resolver + key overrides),
   - Notion-like multi-root (binds only; no DOM model yet).
6. Add unit tests for profile validation/priority and a fixture that loads a
   profile and selects it.

Acceptance:

- Dropping a JSON profile into the directory and running `:vimadapter reload`
  changes the selected adapter/keys.
- Invalid profiles are logged and skipped; Tridactyl still works.
- A profile cannot execute code.

### Phase 5 — first site validations (optional before framework acceptance)

Goal: validate the framework on real surfaces without turning site code into
core branches.

- **Docs:** add a built-in or example adapter that resolves the hidden iframe
  and uses the native dispatcher. Reuse gdocs-vim's MIT driver/editor ideas.
- **Notion:** add a profile/adapter that:
  - treats the focused block as the text target,
  - uses native arrows for `j/k`/`gg`/`G`,
  - uses DOM commands inside the block,
  - handles `dd`/`V` only if the page-first/native path is reliable.
- Add fixtures for both; manual tests on real pages.

Acceptance:

- Basic motions work on real Docs/Notion.
- No text corruption.
- Dedicated extensions work when Tridactyl is yielded.
- Site-specific code lives in adapters/profiles, not in `vim/*.ts` command
  bodies.

### Phase 6 — optional JS adapters / companion extension

Only if needed after phases 1–5.

- Add local JS adapter loading under `vimadapterjs true`.
- Define `apiVersion`, feature detection, error isolation, and a security note.
- If the Vim library must leave core, build a companion extension against the
  same `EditorTarget`/adapter API; do not load a 3.5k-line bundle from
  `tridactylrc`.

Acceptance:

- A JS adapter can be loaded from a local path and selected.
- A broken adapter cannot break Tridactyl.
- The user docs explain the trust model.

## 7. Testing strategy

### Unit tests

- `src/lib/editor/registry.test.ts`: priority, match, yield, invalid adapter.
- `src/lib/editor/capabilities.test.ts`: command gating.
- `src/lib/nativekeys/dispatch.test.ts`: event construction (key, code,
  keyCode/which, view, modifiers, type), sequence ordering, target rejection.
- `src/lib/nativekeys/profiles.test.ts`: platform mappings and profile
  overrides.
- `src/lib/editor/profiles.test.ts`: JSON validation, unknown fields, user
  precedence.

### E2E fixtures

Add local fixtures in the style of `e2e_tests/editor_sandboxes.local.test.ts`:

1. `native_input`: a textarea and a single-root contenteditable that record
   synthetic key events and move a fake caret.
2. `native_docs`: a hidden iframe with a contenteditable body whose handler
   rejects events from the wrong realm/view and moves a fake caret.
3. `native_blocks`: several contenteditables with a page-level ArrowDown/Up
   controller; assert block transitions.
4. `native_yield`: a mock dedicated extension listener; assert Tridactyl does
   not intercept in yield mode.
5. `native_profile`: load a JSON profile and assert the selected keys/target.

Assert the fixture's own model, not just DOM reads. Do not submit these tests
as part of an upstream PR; they are local guards per `AGENTS.md`.

### Manual tests

- Real Google Docs and Notion with the built add-on.
- gdocs-vim + Tridactyl in yield mode.
- Vimtion + Tridactyl in yield mode.
- Standard textarea/contenteditable (no regression).
- Record OS/browser version and exact steps in the handover note.

### Validation commands

Use `doc/editor-poc-architecture-review.md` §8.1:

```sh
node_modules/.bin/tsc --project tsconfig.json --noEmit
eslint --rule 'guarded-keyboard-listeners: off' \
       --rule 'unsupported-apis-chrome: off' \
       --rule 'unsupported-apis-firefox: off' \
       src/lib/editor*.ts src/lib/nativekeys/*.ts
npm exec --yes --package yarn@1.22.22 -- yarn run rebuild
node_modules/.bin/web-ext build --source-dir ./build --overwrite-dest
node_modules/.bin/jest --silent --runInBand --runTestsByPath <files>
```

Add the new unit suites to the unit run and the new fixtures to the local e2e
batch.

## 8. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Firefox pages ignore synthetic keys. | Phase 0 spike; decline gracefully; document unsupported surfaces. |
| Site-specific key semantics vary (word/line/doc, macOS). | Declarative profiles; platform-aware generic profile; per-site overrides. |
| Notion/React rebuilds DOM and ignores direct edits. | Prefer native keys and page-first Backspace/Enter; no `textContent` writes; fixtures that mimic the model. |
| Cross-block DOM selection does not focus the next block. | Use native arrows for cross-block motion; keep DOM commands inside the focused block. |
| Adapter API churn breaks user profiles. | `apiVersion`; small surface; ignore unknown fields; diagnostics. |
| User JS adapters are a security risk. | Declarative first; local files only; `vimadapterjs` off by default; docs. |
| Tridactyl fights dedicated extensions. | `yield` is first-class; no auto-detection; documented unbinds; one modal engine per site. |
| Mode stranding when a command declines. | Capability gating; commands exit modes on attempt; no-op + consume, never throw. |
| Refactor breaks the existing POC. | Phase 1 is behaviour-neutral; keep `vim.*` signatures until modules are migrated; run the full sweep. |

## 9. Open decisions and recommended defaults

Record decisions here as they are made.

1. **Naming:** `native`/`nativevisual` modes and `native.*` commands
   (recommended) vs `fallback`/`raw`.
2. **Adapter format:** JSON profiles first (recommended); TOML/JS later.
3. **Profile storage:** `vimadapterpath` files + `:vimadapter source`
   (recommended) vs only a config object.
4. **Default adapter:** `auto` = DomAdapter for editable fields, native only
   for configured URLs (recommended). Native must not auto-enable everywhere.
5. **JS adapters:** later, off by default (recommended).
6. **Vim library location:** stays in core for this plan; companion extension
   only if decoupling becomes a requirement.
7. **Dedicated-extension detection:** none; explicit `yield` only.
8. **Mode indicator:** show `NATIVE`/`NATIVE VISUAL` (recommended) so the
   capability loss is visible.
9. **Process boundary (2026-12-06):** a decoupled guest extension chosen in
   principle after the maintainer conversation; the core interface (claim
   protocol vs `editorcmd` bridge) is still open — see "Direction change" →
   "Open questions" 1–5. Decisions 1–8 above transfer to the guest
   unchanged.

## 10. Acceptance checklist

- [ ] Phase 0 spike recorded; Docs/Notion synthetic-key channel proven.
- [ ] `EditorContext`/`EditorTarget`/`EditorAdapter`/`AdapterRegistry` added.
- [ ] `DomAdapter` wraps current behaviour; existing e2e green.
- [ ] `native.*` commands and native modes added.
- [ ] Native dispatcher handles standard fields, iframe realms, legacy key
      props, sequences.
- [ ] `keyfeed --page` uses the dispatcher.
- [ ] `vimadapter` config/commands added.
- [ ] `yield` works and is tested with a mock extension.
- [ ] Capability gating prevents unsupported commands.
- [ ] User JSON profiles load from disk; invalid profiles are non-fatal.
- [ ] Example profiles for textarea, Docs-like, Notion-like.
- [ ] Manual tests on real Docs/Notion documented.
- [ ] Coexistence docs for gdocs-vim, Vim-For-Docs, Vimtion.
- [ ] `AGENTS.md` constraints noted; no upstream e2e submission.

## 11. File map / implementation checklist

> 2026-12-06: deferred with the decoupling track — see "What moves where"
> and, for current work, "Near-term direction (2026-12-06)". The near-term
> file map is just: `src/lib/vim/sites.ts`,
> `src/lib/nativekeys/dispatch.ts` (+ tests),
> `doc/editor-adapters/site-spikes.md`, two hostile fixtures, and small
> edits to `src/lib/vim/commands.ts` (the `native` metadata field) and
> `src/content/vim.ts` (the fallback hook).

New files:

- [ ] `src/lib/editor/types.ts`
- [ ] `src/lib/editor/registry.ts`
- [ ] `src/lib/editor/dom-adapter.ts`
- [ ] `src/lib/editor/capabilities.ts`
- [ ] `src/lib/editor/profiles.ts`
- [ ] `src/lib/nativekeys/dispatch.ts`
- [ ] `src/lib/nativekeys/profiles.ts`
- [ ] `src/lib/nativekeys/commands.ts`
- [ ] `src/content/native.ts`
- [ ] `src/background/native.ts`
- [ ] `contrib/native-keys.rc`
- [ ] `doc/editor-adapters/README.md`
- [ ] `doc/editor-adapters/_template.json`
- [ ] `doc/editor-adapters/coexistence.md`
- [ ] `e2e_tests/native_*.local.test.ts`
- [ ] unit tests next to the modules above.

Existing files to touch:

- [ ] `src/content/state_content.ts` — `ModeName`.
- [ ] `src/content/controller_content.ts` — parsers for native modes.
- [ ] `src/lib/vim/modes.ts` — field-mode list/status (or a shared modes list).
- [ ] `src/lib/config.ts` — settings/maps.
- [ ] `src/content/vim.ts` — resolve target through the registry; keep legacy
      DOM path.
- [ ] `src/content.ts` — status indicator labels/theme; iframe/active-element
      plumbing if needed.
- [ ] `src/lib/messaging.ts` — add `editorfn_native` (or generalize proxies).
- [ ] `src/excmds.ts` — `vimadapter` commands.
- [ ] `src/background/vim.ts` — optionally share a proxy helper.
- [ ] `doc/editor-poc-architecture-review.md` — add a follow-up note when the
      seam lands (optional; keep the plan doc as the source of truth).

## 12. Why not move the Vim library to user space now

It is technically possible:

- Tridactyl already has `:js`/`:jsb` and arbitrary JS execution.
- A user bundle could be loaded from a local file via the native messenger.

But a real user-space Vim library needs:

- a stable command/mode registration API,
- a plugin loader with frame propagation and startup ordering,
- API versioning and error isolation,
- distribution/update/security policy,
- a debugging story for users.

That is a plugin platform. Moving the Vim library out is a separate product
decision. The adapter seam is required either way, so build it first.

Recommended split:

- **Core:** target resolution, adapter registry, capabilities, key dispatcher,
  modes/parser, yield, profile loading.
- **Vim library:** motions/operators/commands; built-in for now, replaceable
  later.
- **Adapters:** declarative profiles and, only when necessary, JS modules.
- **Dedicated extensions:** coexist through `yield`.

If the library must leave core later, a companion extension on the same
adapter API is cleaner than evaluating a large bundle from `tridactylrc`.

## Appendix A — Example native map

`contrib/native-keys.rc` (proposed; only source it if you want the fallback):

```vim
# Native-key fallback. Opt in per URL.
# Do NOT enable this on a site where a dedicated Vim extension is active.

set nativeblockunmapped true

bind --mode=insert <Escape> mode native
bind --mode=native <Escape> mode insert
bind --mode=native i mode insert
bind --mode=native a composite native.append ; mode insert
bind --mode=native I composite native.motion line_start ; mode insert
bind --mode=native A composite native.motion line_end ; mode insert
bind --mode=native o native.open_below
bind --mode=native O native.open_above

bind --mode=native h native.backward_char
bind --mode=native l native.forward_char
bind --mode=native j native.next_line
bind --mode=native k native.previous_line
bind --mode=native w native.forward_word
bind --mode=native b native.backward_word
bind --mode=native 0 native.motion line_start
bind --mode=native ^ native.motion line_start
bind --mode=native $ native.motion line_end
bind --mode=native gg native.motion document_start
bind --mode=native G native.motion document_end

bind --mode=native x native.delete_char
bind --mode=native X native.delete_backward_char
bind --mode=native D native.delete_to_line_end

bind --mode=native v native.visual_start
bind --mode=native V native.visual_line_start
bind --mode=nativevisual <Escape> mode native
bind --mode=nativevisual h native.visual_motion left
bind --mode=nativevisual l native.visual_motion right
bind --mode=nativevisual j native.visual_motion down
bind --mode=nativevisual k native.visual_motion up
bind --mode=nativevisual w native.visual_motion word_forward
bind --mode=nativevisual b native.visual_motion word_backward
bind --mode=nativevisual d native.visual_delete
bind --mode=nativevisual x native.visual_delete
bind --mode=nativevisual c native.visual_change
bind --mode=nativevisual y native.visual_yank

# Enable per site, e.g.:
# seturl docs.google.com vimadapter native
# seturl notion.so vimadapter native
```

The final rc should use `bindurl` so the fallback is opt-in and does not
override normal/input binds globally.

## Appendix B — Example profile directory

```
~/.config/tridactyl/adapters/
├── docs.json
├── notion.json
├── example.com.json
└── README.md
```

`docs.json` can declare `target: "docs"` and rely on core's built-in Docs
target resolver once that adapter exists. `notion.json` can declare
`capabilities: ["text", "selection", "nativeKeys", "blocks", "multiRoot"]`
and key overrides.

## Appendix C — Diagnostics output

`:vimadapter current` should print something like:

```
URL:        https://docs.google.com/document/d/...
Target:     iframe.docs-texteventtarget-iframe > body[contenteditable]
Adapter:    native (configured by seturl)
Capabilities: nativeKeys
Yielded:    no
Alternative: gdocs-vim / Vim-For-Docs (install one, then `seturl ... vimadapter none`)
Mode:       native
```

This is the first thing a contributor should run when adding a site.
