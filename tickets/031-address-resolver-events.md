# Ticket 031: One address, one resolver, the `@` event model

Step 1 of the sequence in `architecture.md` §5 (spec ratified 2026-10-19).
Closes gaps G1, G2, G3, G3a.

**Roles:** tests and implementation — Claude. Running tests — the user.

## Status (2026-10-20)

Implemented, awaiting the user's test run and browser pass. Pre-implementation
run matched the prediction table below exactly (72 pass / 6 fail).

- `utils.ts` — `pURL` returns `{ scope, depth, path, bare, params, host,
  protocol }`; `isRel`/`parent` are gone. The `BARE_*` regexes moved here and
  are the only place a raw binding string is inspected.
- `engine.ts` — `resolve(ctx, address)` replaces `resolveSource`; `$`/`*`
  misses go through `resolveValue`, `@` through `wireEvent`.
  `nearestItemScope` + `parentItemScope` collapsed into `rowScopeAt(depth)`.
  `Source` gained `ref()` (the uncalled binding) so `@` can find a function
  without invoking computed exports.
- `component.ts` — `activateAction`, its listener map, and the root guard are
  removed; shares `firstPathSegment`/`hasOwn` with the engine.
- `element.ts` — props resolve through `resolve`; its duplicate
  cross-wrapper/reserved helpers are gone.
- `DispatchDetail.isRel` dropped (no consumer used it — checked all three
  projects).
- Docs: `events.html`, `directives.html` field table, `README.md`,
  `agent.md`, `llms.txt`, `llms-full.txt`; quibble 8 trimmed.

Behavior notes for review: nested action paths (`@click="cart/add"`) now
work — before, `activateAction` looked up the whole path as one export name
and silently found nothing. `engine.ts` now imports `action` from
`component.ts` (a type-safe cycle: neither module uses the other at
evaluation time).

## Contract

**I1. One address.** `pURL` parses a binding once into a typed address that
says which scope it targets: `lexical | row(depth) | root | wrapper(id) |
reserved`, plus `path` and `params`. Nothing downstream re-reads the raw
string. The public `pURL` fields used by `DirectiveContext` (`path`, `isRel`,
`parent`, `params`, `host`, `protocol`) can be reshaped — pre-alpha, no
compat constraint — but update `docs/directives.html`'s field table in the
same change.

**I2. One resolver.** `resolve(ctx, address) → Source | null` replaces
`resolveSource`'s six positional args. `$`, `*`, `@`, and child-wrapper props
all call it. Miss policies stay as ratified, each stated once:

| Consumer | Miss |
| --- | --- |
| `$`, `*` | static literal + warning (feature, keep the warning) |
| `@` | no handler; warn at wake; still dispatch |
| props | static literal, JSON-parsed, no warning |
| any, `//id/…` | warn, inert |
| any, reserved protocol | inert |

**I2a. `@` event model.** For `@click="save"`:

1. Wake: resolve `save` through I2. Unresolved, or resolves to a
   non-function → `console.warn` naming the binding (and which case).
2. Event: apply `?prevent`/`?stop`/`?immediate` to the native event as today.
3. Dispatch `new CustomEvent('save', { bubbles: true, cancelable: true,
   detail })` from the element. `detail` keeps `originalEvent`, `path`,
   `isRel`, `item`.
4. If `dispatchEvent` returned true and the source's **current** value is a
   function, call it through `action()` with the CustomEvent.
5. Loop guard: a per-binding `dispatching` flag around step 3; the binding
   ignores events that arrive while it is set. Replaces the name-keyed guard
   at `engine.ts:481`.

`?prevent` is never implied (no `@submit` special case).

`ComponentRuntime.activateAction`, its action ref-count map, the root-guard
listener, and `ComponentBindingRuntime.activateAction` go away
(`component.ts:120-155`, `engine.ts:32, 490-493`).

## Tests

New, in `tests/events.test.ts` (10 tests). Expected **before**
implementation (predicted from source, not run):

| Test | Today |
| --- | --- |
| row function callable with `./` | fail |
| reads current function at event time | pass |
| updates bound DOM after the event | pass |
| bubbles to ancestors even when handled | pass |
| ancestor can veto by cancelling | fail — root listener runs before page listener |
| unresolved name warns, still dispatches | fail — no warning |
| non-function row field shadows module action | fail — module action runs |
| child event doesn't run unbound parent action | pass |
| parent relays same-named child signal | fail — name-keyed guard |
| mutually-triggering bindings each run once | **fail by infinite recursion** — expect a stack-overflow error and noisy output until implemented |

All existing suites must stay green unchanged, in particular
`core.test.ts` "@event actions named like native events run once" and
"@event bindings can listen to custom events", and
`resolution.test.ts` "@event detail.item…". If the implementation needs an
existing test edited, flag it on this ticket rather than editing it — that
means the contract moved.

## Docs that become true in the same change

- `site/views/docs/events.html` — the default-action model, bubbling,
  cancelling, lexical/row actions, the warning.
- `site/views/docs/directives.html` — `DirectiveContext` field table if the
  address shape changes.
- `README.md` "Events"; `site/agent.md`, `site/llms.txt`,
  `site/llms-full.txt` event sections.
- `tickets/000-minor-quibbles.md` — drop the `@event` half of item 8.
- `architecture.md` — mark G1–G3a closed.

## Commands (user)

```sh
bun test tests/events.test.ts   # the new contract
bun run review                  # full gate: typecheck, build, tests, Playwright
bun run build && bun run site:sync
```

Then a browser pass on the live consumers (all upgrade in unison):
data-wrapper.org docs events section, `csbhi` and `gilansalehi.github.io`
— click through the menus, evidence previews, theme/color controls (the
48 existing `@` bindings).
