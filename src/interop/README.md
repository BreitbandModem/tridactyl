# External extension API

A small, versioned API other extensions can use to drive Tridactyl's page mode and run bindings from a dedicated external namespace. It is not a remote command palette: only the commands below are accepted, and every command is scoped to the sender's tab.

## Register a client

Add the client's permanent manifest ID to `REGISTERED_CLIENTS` in `external_api.ts`. Unregistered senders are ignored.

## Call it

```ts
const response = await browser.runtime.sendMessage("<tridactyl-extension-id>", {
    api: "tridactyl",
    version: 1,
    command: "ping",
})
```

A registered client can only send from a content script, because Tridactyl answers in the top frame of `sender.tab`. The request/response types live in `external_api_types.ts`; `external_api.integration.test.ts` is a runnable usage template.

## Commands

| Command | Arguments | Result |
| --- | --- | --- |
| `ping` | none | API version, supported commands and the current Tridactyl mode. |
| `mode X` | one mode name | Runs vanilla `mode X` and returns the post-state. |
| `unfocus` | none | Blurs the deep active element, resets hints and returns the post-state. |
| `hint` | optional target-selection flags | Runs Tridactyl hint mode and resolves on selection or cancellation. |
| `bindings` | 1–8 context names | Canonical keys configured in `externalmaps` plus `external<context>maps`. |
| `runbinding` | one context and one key | Runs the user-configured command for that key. |

`mode` and `unfocus` keep Tridactyl's existing semantics. For a deterministic release, call `unfocus` and then `mode normal`, and check `editable` in the response.

`hint` accepts `:hint` arguments. The host parses them with `HintConfig` and rejects only the two code-execution paths: JavaScript callbacks (`-F`) and arbitrary excmds (`-W`). Every other flag is a capability the client may use, including selectors, filters, action/open modes and rapid hinting. The arguments are passed to the vanilla `hint` implementation after this check. An old host rejects arguments, so a client should retry the plain `hint`. While a hint is starting or active, another `hint` command is rejected with `hint already active`.

## External binding namespaces

`bindings` and `runbinding` never accept a command string. They resolve keys against maps the user configures with normal `bind`/`bindurl`:

```vim
" Available in every guest context.
bind --mode=external gs hint -c ".some-toolbar"

" Guest visual mode only.
bind --mode=externalvisual f hint -J -c "[data-qa='texty-formatting-button'], .c-texty_button"

" Guest visual-line mode only.
bind --mode=externalvisualline F hint -J -c ".formatting-button"

" URL-scoped (the top frame's URL).
bindurl '^https://app\.slack\.com' --mode=externalvisual f hint -J -c ".c-texty_button"
```

Tridactyl merges `externalmaps` with `external<context>maps`; the context-specific entry wins. These are plain binding namespaces, not live Tridactyl modes: no `mode external` switch exists, and Tridactyl may stay in insert or any other state.

Only canonical key strings are returned to the client. Explicit keydown/keyup binds (`<D-…>`, `<U-…>`) and the inheritance marker are filtered out; external maps do not inherit from `nmaps`.

## Response

Successful responses include `ok: true`. Mode-changing commands add the post-state:

```json
{ "ok": true, "mode": "normal", "editable": false, "hintActive": false }
```

`hint` adds `status: "selected" | "cancelled"` and, for a selected element, a serializable `target` (`tag`, `id`, optional `href`). Rapid hinting (`-q`, `-br`) resolves with an array of selections; an empty array is reported as `cancelled`.

`bindings` returns only keys:

```json
{
    "ok": true,
    "bindings": { "normal": ["f", "gs"], "visual": ["f"], "visualline": [] }
}
```

`runbinding` returns `handled: false` for a stale or unknown key, or runs the command and returns `handled: true` with the post-state. `handled` only says that a key resolved: Tridactyl logs command errors (bad excmd, missing `native` helper, a throwing `js` command) and still answers `handled: true`, so the response does not confirm that the command succeeded. `acceptExCmd` awaits async commands, so a hint binding resolves only when the hint is selected or cancelled.

Envelope and argument errors use `{ "ok": false, "error": "..." }`.

## Security

`externalmaps` and `external<context>maps` are a grant to every registered client. Any registered client can invoke every binding in those maps programmatically, without a real key press. Do not put sensitive binds there, keep the client allowlist small, and never inherit `nmaps` into the external namespace. Per-client namespaces or sender-ID-to-context mapping can be added later.
