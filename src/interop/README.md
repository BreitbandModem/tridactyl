# External extension API

A small, versioned API other extensions can use to discover keys the user has bound for them in Tridactyl and run one of them by key. It is not a remote command palette: clients cannot send command strings, hint arguments, `js`, `native` or raw composites.

## Authorization

There is no client allowlist. The bind is the grant: a client can only ever see and run keys the user has bound into its own namespace, `external<context>@<client-id>maps`. The browser supplies the client's manifest ID as `sender.id`, which an extension cannot forge, and Tridactyl composes the namespace from it. An extension the user has not bound anything for gets empty answers everywhere (`bindings: []`, `handled: false`); it cannot enumerate other clients' keys.

## Call it

```ts
const response = await browser.runtime.sendMessage("<tridactyl-extension-id>", {
    api: "tridactyl",
    version: 1,
    command: "bindings",
    args: ["contextA", "contextB"],
})
```

A client can only send from a content script. Tridactyl answers in the top frame of `sender.tab`; the client cannot choose another tab. The request/response types live in `external_api_types.ts`.

## Commands

| Command | Arguments | Result |
| --- | --- | --- |
| `bindings` | 1–8 context names | Canonical keys the user bound for this client in the requested contexts. |
| `runbinding` | one context and one key | Runs the key's command in this client's namespace. |

`runbinding` awaits the command, so a binding that starts an asynchronous command such as `hint` resolves only when that command finishes. A binding that never finishes (a `hint` the user never resolves) leaves the request pending, so a client should use its own timeout. `handled: true` means the binding was found and awaited; Tridactyl logs command errors and still reports `handled: true`, so the response does not prove that the command succeeded. An external run is transparent to `:repeat`: it never replaces the command the user's `.` would execute.

## External binding namespaces

`bindings` and `runbinding` never accept a command string. They resolve keys against the client's own namespace, which the user configures with normal `bind`/`bindurl` using the client's manifest ID:

```vim
" In the context the client calls "mycontext".
bind --mode=externalmycontext@{12345678-1234-1234-1234-123456789abc} f hint -c ".some-toolbar"

" A second context for the same client.
bind --mode=externalothercontext@{12345678-1234-1234-1234-123456789abc} gs hint -c ".some-other-toolbar"

" URL-scoped; the pattern matches the top frame's URL.
bindurl '^https://example\.com' --mode=externalmycontext@{12345678-1234-1234-1234-123456789abc} f hint -J -c ".toolbar"
```

`--mode=external<context>@<client-id>` creates `external<context>@<client-id>maps` on demand; no configuration entry is required in advance. The client ID is the manifest ID from the client's documentation; `about:debugging` and the extension's own settings page also show it.

A context is any client-chosen name matching `^[A-Za-z0-9_-]{1,32}$`; there is no fixed set of contexts and no `mode external` switch. Tridactyl's current mode is irrelevant.

Because a context cannot contain `@`, the first `@` in a namespace splits it unambiguously into context and client ID, so two extensions can never be given IDs that make their namespaces collide — not even deliberately.

Only canonical key strings are returned. Explicit keydown/keyup binds (`<D-…>`, `<U-…>`) and the inheritance marker are filtered out; external maps do not inherit from `nmaps`.

## Envelope and validation

```json
{
    "api": "tridactyl",
    "version": 1,
    "command": "runbinding",
    "args": ["contextA", "gs"]
}
```

`args` is a string array with at most 8 entries of at most 256 characters. `bindings` accepts 1–8 valid context names; `runbinding` accepts exactly a context and a non-empty key. Unknown APIs, versions, commands, contexts or argument shapes return `{ "ok": false, "error": "..." }`.

## Response

Successful responses include `ok: true`:

```json
{
    "ok": true,
    "bindings": { "contextA": ["gs"], "contextB": [] }
}
```

```json
{ "ok": true, "handled": true }
```

`handled: false` means there is no binding for that key.

## Security

A binding in `external<context>@<client-id>maps` is a grant to exactly that extension: only it can trigger that command programmatically, without a real key press, and only in the tab it sent from. Bind only what you are happy for that extension to run on its own initiative, and never inherit `nmaps` into an external namespace.
