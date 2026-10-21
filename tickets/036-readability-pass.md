# Ticket 036: Readability pass before human review

**Roles:** implementation — Claude. Running tests — the user. Review — the
user, reading `src/lib/` with `architecture.md` §3 as the guide.

No behavior change, except the `$`-bound action guard landed just before it
(`events.test.ts`).

## What moved

- `engine.ts` (760 lines, five concerns) split into one file per concern:
  - `reactivity.ts`: `Cells`, `flush`, `action`, `isAction`. This was taken
    out of `engine.ts` and `component.ts`, which removes their import cycle.
  - `formatters.ts`: the `?param` pipeline (`formatter`, `unknownParam`) and
    `DW_FORMATTERS`.
  - `bind.ts`: `$` writes and security sinks.
  - `engine.ts` is now ~370 lines: types, owner tree, rows, `resolve`, `wire`,
    `wake`, `DW_DIRECTIVES`.
- `utils.ts` gained `Registry`, `hasOwn`, `firstPathSegment`, `restPath`.
- `captureSlots` moved to `element.ts`, its only user. `CapturedSlots` moved
  to `component.ts`, next to the factory context that uses it.

## What collapsed

- `ComponentRuntime`:
  - `read`/`reader`/`has` folded into `source` + a private `value`.
  - The unused `root` field and constructor arg are gone. The constructor is
    now `new ComponentRuntime(module, instance?)`, and the tests were updated.
- `ownedContext` merged into `ownerOf`.
- `BARE_BINDING` removed: the lexical check reuses `BARE_PATH` on the raw
  name before `?`/`#`.
- `p` alias dropped; `pURL` is the one name. No consumer imported `p`.
- `PROP_ALIASES`:
  - Lookups use the lowercased name.
  - The dead `class` entry is gone; `class` is handled before the alias
    lookup.
  - The duplicate `unsafeHTML` key is gone.
- `ComponentBindingRuntime` type inlined into `Wrapper`.
- Props: `inputProp` returns the final value directly. Before, the code used a
  `typeof … === 'string'` check after the fact to decide whether to
  JSON-parse.
- `element.ts` has a header explaining each loader step, including why the
  import maps and the shim exist.

## Docs

- `architecture.md` §3 (reading guide).
- `CLAUDE.md` Framework analysis is now a file map plus pointer, so it no
  longer duplicates `architecture.md`.
- README source layout.
- `testing.md`.
- `info/api.html`, `agent.md` and `llms-full.txt` (`p` removed).

## Commands (user)

```sh
bun run review
bun run build && bun run site:sync
```
