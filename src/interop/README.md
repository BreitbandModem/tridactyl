# External extension API

A small, versioned API other extensions can use to drive Tridactyl's page mode. It is not a remote command palette: only the four commands below are accepted, and every command is scoped to the sender's tab.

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
| `hint` | none | Runs Tridactyl hint mode and resolves on selection or cancellation. |

`mode` and `unfocus` keep Tridactyl's existing semantics. For a deterministic release, call `unfocus` and then `mode normal`, and check `editable` in the response.

## Response

Successful responses include `ok: true`. Mode-changing commands add the post-state:

```json
{ "ok": true, "mode": "normal", "editable": false, "hintActive": false }
```

`hint` adds `status: "selected" | "cancelled"` and, for a selected element, a serializable `target` (`tag`, `id`, optional `href`). Errors use `{ "ok": false, "error": "..." }`.
