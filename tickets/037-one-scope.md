# Ticket 037: One scope, loud misses

**Roles:** implementation: Claude. Running tests: the user.

## 1. Rows and runtimes are one `Scope`

`reactivity.ts` now has `Scope`: a lookup (`has`/`get`, plus `item` for rows)
and the cells bound to it.

- `ComponentRuntime` is a `Scope` over the instance, then the module.
- A `*list` row is a `Scope` over its current item.
- Removed: `SourceScope`, `Row`, `rowSource` and `rowScope`.
- `Source` and `Item` moved to `reactivity.ts`. `engine.ts` re-exports them.

Behavior change: a function on a row item is now a computed value under `$`/`*`,
the same rule as exports. Before, `$text="./label"` on a function field
rendered the function's source text. `@` still gets the function uncalled
(`@click="./toggle"`).

## 2. Every `$`/`*` miss warns

There is one message for all misses: `data-wrapper: unresolved binding "<raw>"`.

- A bare name or row path still renders as a static literal.
- Anything else (`$text="Hello world"`, `/typo`, `//id/…`) stays inert. Before,
  the first two were silent.
- Reserved protocols stay inert and silent.

## 3. Dead `_key` row attribute removed

Nothing read it.

## Tests

`scopes.test.ts`:

- New: "a function on a row item is a computed value".
- New: "every unresolved $ binding warns, even when it renders nothing".
- Updated: the cross-wrapper test expects the generic message.

## Docs

`architecture.md` (R2 table, R5, §3, history), `CLAUDE.md` file map, README
layout, `errors.html`, `llms-full.txt`, `testing.md`.

## Commands (user)

```sh
bun run review
bun run build && bun run site:sync
```
