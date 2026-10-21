# Ticket 033: Public directive API — the extensibility lock

Step 3 of `architecture.md` §5. Closes G6, G7, G9.

**Roles:** implementation and tests — Claude. Running tests — the user.

## Lock criterion

The built-in directives are written against the public API only.
`src/lib/directives.ts` holds `*list`, `*if`, `*src` and imports nothing but
types that `index.ts` exports. If a future built-in needs something private,
the public API is incomplete — fix the API.

## Contract

`DirectiveContext` gains two owner factories (I5):

- `block()` → `Owner` `{ ctx, cleanup(off), dispose() }` — a child owner with
  no names. Wake replaceable DOM under `ctx`, register its removal with
  `cleanup`, `dispose()` before re-rendering. The parent's teardown disposes
  it too. Fixes G6: a re-rendering directive no longer accumulates bindings
  on its own context.
- `row(item)` → `RowOwner` = `Owner` + `update(item)` — a child owner whose
  bindings resolve against `item` first (`./label`); `update` swaps the item
  and refreshes them.

Params have owners (I6): a `DirectiveHandler` may carry a static
`params: string[]` (like `observedAttributes`); `*list` declares `key`.
`@` owns `prevent`/`stop`/`immediate`. Every other param must be a
registered formatter, or wiring throws `unknown param "?x" in attr="value"`.

## Status (2026-10-20)

**Done.** 83 tests green (user, 2026-10-20).

- `engine.ts` — `Owner`, `RowOwner`, `DirectiveHandler.params`;
  `ownerOf`/`rowOwnerOf` back `block()`/`row()`. `formatter()` takes the
  consumer's owned params and throws on strays. `Row`, `createRow`,
  `reconcile`, `mountBlock`, and the three directives left the engine.
- `directives.ts` — new; the three built-ins on the public API.
- `utils.ts` — `cloneTemplate` removed (only the built-ins used it).
- `index.ts` — exports `Owner`, `RowOwner`.
- Tests: four new in `directives.test.ts` (block() disposal, row() scope +
  update, unknown params throw, directive-declared params).
- Docs: `directives.html` (owners, params, field table), `limitations.html`
  and README (the "cannot create row scopes" limitation is gone),
  `formatters.html`, README + `llms-full.txt` formatter rule, `info/api.html`.

Param scan of all three projects before landing: every param in use is a
formatter, `key` on `*list`, or `prevent` on `@` — nothing starts throwing.

Not addressed (sharp edge #4, still open): `*list`/`*if` clone only the
template's first element; `*src` inserts the whole body.

## Commands (user)

```sh
bun run review
bun run build && bun run site:sync
```
