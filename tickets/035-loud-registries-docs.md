# Ticket 035: Loud registries, `$` property matching, reactivity rule

Step 5 of `architecture.md` §5. Closes G10–G13. Completes the sequence.

**Roles:** implementation and tests — Claude. Running tests — the user.

## Contract

- **I7 — registries validate.** `DW_DIRECTIVES.set` / `DW_FORMATTERS.set`
  throw on a name no binding can reach and on redefinition
  (`customElements.define` semantics; `delete` first to replace on purpose).
  Directive names must be lowercase (`/^[a-z][a-z0-9_.-]*$/` — they come from
  attribute names). Formatter names are query keys, which keep their case, so
  only whitespace, `&`, `=`, `?`, `#`, `/` are refused. Built-ins count as
  taken: overriding `date` for a locale is delete-then-set.
- **I7a — `$name` → property if one matches, else attribute.** The match
  ignores case and covers the element's writable properties (accessors with a
  setter, or writable non-function data). Methods never match. The
  prototype-chain index is cached per prototype; the element's own properties
  are checked at bind time. Before, `$readonly="locked"` with `locked = false`
  did `setAttribute('readonly', 'false')`, which made the input read-only.
- **I8 — "reassign, don't mutate"** is now stated in the docs
  (`docs/reactivity.html`, README, `llms.txt`, `llms-full.txt`, `agent.md`).
  Since ticket 034, a binding that reads a field sees in-place edits to that
  field; a binding that reads an array or object needs a new reference.
- **G13 — literal props.** The README and `testing.md` now say unresolved
  inputs are JSON-parsed static values (`start=5` → `5`).

## Status (2026-10-20)

**Done.** 87 tests green (user, 2026-10-21).

- `engine.ts`: a `Registry` Map subclass backs both registries (built-in
  formatters go in through `set`). `setProp` is replaced by
  `setter`/`propertyFor`.
- Tests: `directives.test.ts` "registries refuse unreachable names and
  redefinition"; `core.test.ts` "$ writes a property matched regardless of
  case, else an attribute" (fails on the old code).
- Docs: `tokens.html` (`$` matching), `directives.html` + `formatters.html`
  (registration rules), `reactivity.html` ("Reassign, don't mutate"), README,
  `testing.md`, `llms.txt`, `llms-full.txt`, `agent.md`.

Scan: no live project calls `DW_DIRECTIVES.set` / `DW_FORMATTERS.set` (only
doc samples, none of which redefine), so nothing starts throwing.

## Commands (user)

```sh
bun run review
bun run build && bun run site:sync
```
