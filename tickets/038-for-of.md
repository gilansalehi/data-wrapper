# Ticket 038: `*for="item of list"`

**Roles:** implementation: Claude. Running tests: the user. Design ratified by
the user on 2026-10-21.

## What

`*for="todo of todos"` is `*list` with a name for each row item.

- Inside the row, `todo` is the item. `todo/done` reads a field, and `tag`
  binds a primitive item itself.
- A bare name sees only the alias, not the item's fields, as in `for…of`.
  `./field` still reads fields.
- Nested rows reach outer items by name, so they don't need `../`.

## How

- `wire` (`engine.ts`):
  - `FOR_OF` splits a `*` value into the alias and the address.
  - The address resolves as usual.
  - The alias goes to `rowOwnerOf`, so every `row(item)` the directive creates
    names the item.
- `DirectiveHandler.alias = true` opts a handler in. `listDirective` sets it,
  and is registered as both `list` and `for`. Any other directive given
  `x of y` throws.
- `Lookup.lexical` (`reactivity.ts`) narrows what a bare name sees. `Scope.source`
  takes a `lexical` flag, which the resolver's lexical climb sets.

## Known edge (quibble)

If an item has a field with the same name as the alias (`*for="tag of tags"`
over `{ tag: … }`), `./tag` reads the item, not the field.

## Tests (`core.test.ts`, `*for` section)

- names the item and updates like any row
- primitives
- nested rows read the outer item by name
- bare names see only the alias
- `x of y` on `*if` throws

## Docs

- `directives.html`: a new section, plus the `alias` note for custom directives.
- `tokens.html`, README, `agent.md`, `llms.txt`, `llms-full.txt`.
- `architecture.md`: R7, decisions, history.
- `CLAUDE.md` file map.

## Commands (user)

```sh
bun run review
bun run build && bun run site:sync
```
