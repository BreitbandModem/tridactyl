# Plan: differential fuzzing of the Vim editing layer

Status: idea / not started (2026-12-06)

## Goal

A local harness that generates keystroke sequences for Tridactyl's opt-in
Vim editor layer, runs them in a real Firefox against real editing surfaces
(plain fields, sandboxes, and eventually Notion/Slack/Jira/Google Docs), and
checks the results against a reference implementation.

Scope: **only the Vim editing layer** (`vimCommands` / `vimCommandMeta` in
`src/lib/vim/commands.ts`). Not the full excmd/keybind surface: most of it is
destructive or unrelated to editor behaviour.

This is local test tooling, not an upstream PR (see `AGENTS.md`).

## Core idea

Use **Neovim as an executable specification**. For each case:

1. Seed a buffer with the same text and caret position.
2. Feed the same keys, one at a time.
3. Compare text, caret, selection, registers and mode after each key.

Neovim 0.12.6 is installed on the dev machine. Drive a persistent
`nvim --embed` process over msgpack RPC (`nvim_buf_set_lines`,
`nvim_win_set_cursor`, `nvim_feedkeys`, `getline`/`getreg`/`mode`).
Snapshotting after every key localises the first divergence and makes
shrinking cheap.

Pin a canonical Vim profile and document it as Tridactyl's contract:
`nocompatible`, `virtualedit=`, `selection=inclusive`, `whichwrap=`,
`backspace=indent,eol,start`, `clipboard=`, default `iskeyword`. Anything
outside that profile is out of scope.

Compare keystrokes, not proxy commands. Skip `operator_start`, `char_apply`
and `char_cancel` as direct comparisons; they are internal to the mode
machine.

## Why differential

Black-box invariants ("no crash, selection in range") are cheap but weak.
On a site that owns its editing model there is no direct correctness oracle.
Comparing against Vim gives one, at the cost of a projection layer and an
explicit divergence table.

## Observability tiers

- **Tier A — exact model:** `input`, `textarea`, plain `contenteditable`,
  and the existing sandboxes (`e2e_tests/sandboxes/`). Full differential
  against Neovim. No auth; can run in CI.
- **Tier B — projectable DOM:** Notion blocks, Slack `.ql-editor`, Jira
  ProseMirror, Docs accessibility mirror. Differential on normalised text
  and caret; invariants for marks/async state. Throwaway account plus a
  persistent logged-in profile; nightly.
- **Tier C — opaque:** Google Docs canvas mode. Invariants only: no crash,
  no stranded mode, caret moved, page still editable. Deletes are known
  broken there (see `doc/editor-adapters/site-spikes.md`).

## Components

Proposed location: `e2e_tests/fuzz/` (local-only, gitignored).

- `targets/` — one adapter per surface: URL, readiness/login check, editor
  locator, model reader, reset procedure, allowed commands, tier.
- `vim.ts` — pinned Neovim RPC driver and buffer/register/mode readers.
- `projection.ts` — canonical DOM-to-buffer reader. Caret is an absolute
  character offset in the projected text, so Vim `(line, col)` and DOM
  `(node, offset)` are comparable. One documented block-boundary policy;
  `logical` vs `visual` line made explicit.
- `generator.ts` — seeded, mode-aware keystroke sequences derived from
  `vimCommandMeta`: counts 1–9, motions, text objects, operators × motions,
  visual ops, registers, `f`/`t`/`r` captures. A separate arm generates
  invalid sequences (`d` with no motion, `f` with no char, `Escape`
  mid-operator) to assert clean decline.
- `oracles.ts` — differential comparison plus invariants: no uncaught
  content-script error, mode always resolves, selection stays in range,
  page remains editable.
- `shrink.ts` — minimise the key sequence first, then the text.
- `report.ts` — seed, surface, initial model, keys, expected vs actual at
  the first divergence, console errors, screenshot, replay command.

Reuse `e2e_tests/editor_session.ts` for actuation (`open`, `focus`, `press`,
`pressWithPause`, `waitForMode`, `text`, `selection`) and
`e2e_tests/utils.ts` for the browser/extension lifecycle.

## Divergence table

Every expected mismatch is declared, keyed by command/surface/sequence
shape, with a reason and link. Undeclared divergence is a failure. This is
what turns differential noise into a specification and is the main
deliverable of the exercise.

Examples to seed it:

| Case | Vim | Tridactyl/site | Why |
| --- | --- | --- | --- |
| `dd` on the only line | leaves an empty line | block removed | block model |
| `j`/`k` | logical line | visual/wrapped line | site layout |
| `cw` at word end | acts like `ce` | varies | implementation |
| `w`/`b` | `iskeyword` classes | DOM token classes | text model |
| `$` | stops on last char | may include trailing space | projection |
| linewise `p` | below current line | block insertion | block model |
| `u` | undo tree | site undo grouping | platform |
| `x` at EOL | no-op | may join lines | DOM edit |

## Corpus and generation

Stress the text model rather than only the happy path: empty, one char, one
line, trailing spaces, tabs, multiple spaces, blank lines, punctuation-only,
unicode/emoji/combining marks, long wrapped lines, code blocks, and
site-realistic text (mentions, links). Reset per case and verify the
baseline matches the fixture; treat baseline drift as an infrastructure
error, not a finding.

## Live sites

- Persistent Firefox profile, logged in manually once (including 2FA);
  scripted logins to Google/Slack/Notion are unreliable.
- Dedicated throwaway account/workspace and scratch documents/channels.
  Fuzzing deletes and puts mutates real data and can notify people.
- Keep runs low-rate and on the user's own account; automated interaction
  may violate the sites' terms.
- Site DOM drifts, so locators and readiness checks stay isolated in
  `targets/` and are expected to need maintenance.

## Phases

1. **Differential core:** Neovim driver + projection on `textarea` and plain
   `contenteditable`. No browser site, no auth. Write the first divergence
   entries here.
2. **Sandboxes:** extend to Quill/ProseMirror/Slate via `docText()`. This
   covers Slack/Jira/Discord-like editors and can run in CI.
3. **Live Tier B:** Notion, Slack, Jira adapters with throwaway accounts;
   nightly, invariant fallback.
4. **Docs:** accessibility mirror in Tier B; canvas smoke only.
5. **Polish:** shrinker, nightly automation, report dashboard.

## Non-goals

- Proving correctness of the full Tridactyl command surface.
- Fuzzing visual/user-facing chrome (hints, command line, tabs) or network
  behaviour.
- CI runs against authenticated live sites.
- Upstream pull requests; this stays local per `AGENTS.md`.

## Open questions

- Does the differential target Neovim behaviour, or a documented
  "Tridactyl Vim subset" derived from it? (Recommendation: Neovim, with an
  explicit divergence table.)
- Should the projection treat wrapped visual lines as lines on Tier B, or
  restrict differential cases to logical lines there?
- How much of the sandbox model (`docJSON`, marks) should feed the oracle
  beyond plain text?
