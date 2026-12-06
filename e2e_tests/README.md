# Local editor e2e tests

These suites drive a real Firefox with the built add-on. They are local
guards for the opt-in Vim editor layer and are not submitted in upstream
pull requests (see `AGENTS.md`).

## Running

```sh
yarn test:unit        # jsdom unit tests, no browser
yarn test:e2e:fast    # e2e only; expects a current web-ext-artifacts zip
yarn test:e2e         # rebuild the add-on, zip it, then run e2e
```

`yarn test:e2e:fast` is the inner loop. It prints a clear error if no
artifact exists, so run `yarn test:e2e` (or `yarn run rebuild &&
yarn run make-zip`) after changing `src/`. It also rebuilds the editor
sandboxes; install their dependencies once with
`cd e2e_tests/sandboxes && npm ci`.

## Sandboxes

`e2e_tests/sandboxes/` bundles real ProseMirror (Jira-like), Quill
(Slack-like) and Slate (Discord-like) editors. The sandbox suite asserts
their own models, so a command that only changes the DOM without updating
the page's editor model fails. See `sandboxes/README.md` for what is modeled
and what is deliberately out of scope.

## One browser per file

Starting Firefox and installing the add-on costs ~2.5s. Running a test body
in a browser that is already up costs ~0.3s. `e2e_tests/utils.ts` therefore
keeps one driver per test file:

- The first `getDriver()` launches Firefox and keeps the extension tab.
- Later `getDriver()` calls navigate back to that tab, close extra tabs, and
  clear the user config. Tests get a clean starting point without a launch.
- `quitDrivers()` is intentionally a no-op now. `e2e_tests/failfast.js`
  registers a suite-wide `afterAll` that calls `quitAllDrivers()`.

Do not add per-test `getDriver()` launches back. If a test genuinely needs a
fresh profile, use `getDriverAndProfileDirs()` and document why.

## New suites: use EditorSession

`e2e_tests/editor_session.ts` wraps the common workflow:

```ts
let session: EditorSession
beforeAll(async () => { session = await EditorSession.start() })
afterAll(() => session.stop())
beforeEach(() => session.reset())

await session.config({ x: "vim.delete_under_caret" })
await session.open(pages.url("/"), "editor")
await session.press("x")
await session.waitFor("the character to be deleted", async () =>
    (await session.text("editor")) === "lpha")
```

Use `waitForMode` after a key that changes mode (`v`, `V`, `d`, `c`,
`f`, `I`, `A`, ...) and `waitFor` for text, selection, or page state. Do not
add `driver.sleep()`; fixed delays make the suite slower and hide races.
`pressWithPause` exists only for multi-key sequences such as `>>`, where the
controller must parse the prefix before the next key arrives.

## Fidelity fixtures

`editor_surfaces.local.test.ts` covers the element types Firefox can expose:
text/search inputs, textarea, `contenteditable`, `contenteditable="plaintext-only"`,
and the email/number type-swap workaround. Behaviour suites should keep using
hostile pages that mimic real editors (Slack Backspace, Jira Tab and
`span.code`, ProseMirror trailing breaks) rather than only passive markup.

`editor_shadow_dom.local.test.ts` covers editors in open, closed, nested and
dynamically attached shadow roots, focus switching between hosts, and an
iframe inside a shadow root. `editor_iframe.local.test.ts` covers same-origin
frames (textarea, contenteditable, nested, `srcdoc`, `about:blank`, reload)
and cross-origin pass-through. Same-origin assertions reach into the frame
through `contentDocument`; the cross-origin case switches Selenium into the
frame so the embedded page receives its own keys. Fields in another frame
belong to another Window, so editor code must not use this realm's
`instanceof` checks.
