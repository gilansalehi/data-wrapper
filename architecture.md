# Architecture

How `src/lib/` works, as built. The pre-1.0 refactor (tickets 031–035,
Oct 2026) turned this file from a gap analysis into a description; the
history is at the bottom. Scope: the reactivity and data model — how values
are named, resolved, observed, changed, and torn down — plus a map of the
loader.

---

## 1. The model in one paragraph

State is ES module exports (shared), a factory's instance (per wrapper), and
`*list` row items (per row). Templates bind to it with three attribute
tokens. Nothing tracks reads: after an `action()` (or a manual `flush()`),
every live binding re-reads its value and writes the DOM only if the value
changed by `Object.is`. Teardown follows one owner tree.

React's *rules* on AngularJS's *engine*:

| Concern | React | data-wrapper |
| --- | --- | --- |
| State | `useState`; store libs | `export let`, factory instance, row items |
| Write signal | `setState(next)` | assignment, then `action()` / `flush()` |
| Change detection | `Object.is`; reassign, don't mutate | the same, per binding |
| Derivation | expressions in render; `useMemo` | function exports, called with no args on read |
| What re-runs on a write | the subtree that set state | every live binding (global dirty-check) |
| Effects + cleanup | `useEffect` | directives (`*`) and `factory.cleanup` |
| Ownership | fiber tree | owner tree of binding contexts |
| Context | `createContext` | the lexical scope ladder |
| Lists | `key` | `?key=`, default `id` |
| Data down / events up | props + callbacks | `src` query → `props`; bubbling `CustomEvent`s |
| Composition | `children`, portals | slots + `*src` |

A directive is `useEffect` bound to an element: value in, DOM out, cleanup on
teardown.

---

## 2. The rules

Each is enforced in one place.

**R1. One address.** Every binding value is parsed once by `pURL`
(`utils.ts`) against `dwrl://data-wrapper/` into
`{ scope, depth, path, bare, params, host, protocol }`. `scope` is
`lexical` (bare name), `row` (`./`, `../`×depth), `root` (`/`), `wrapper`
(`//id/`), or `reserved` (any other protocol; inert). Nothing downstream
re-reads the raw string.

**R2. One resolver.** `resolve(ctx, address) → Source | null` (`engine.ts`)
serves `$`, `*`, `@`, and child-wrapper props. A bare name walks the context
chain: nearest row → outer rows → instance → module. A `Source` is
`{ read, ref, subscribe }`; `ref` is the binding uncalled (what `@` needs).
Each consumer owns its miss policy:

| Consumer | Miss |
| --- | --- |
| `$` / `*` | always warns; a bare name or row path also renders as a static literal (`$text="Hello"` renders `Hello`), anything else stays inert |
| `@` | no handler; the event still dispatches, + warn |
| props | literal, JSON-parsed when possible, no warn (`?start=5` → `5`); a missing `//id/…` warns and is omitted |

**R3. Three tokens, one grammar.** `$` writes to the node, `*` alters the
DOM, `@` triggers an action. They share the address and the resolver, not a
handler table.

- `$name` writes the element's writable property matched case-insensitively
  (the parser lowercases `$readOnly` to `readonly`), else `setAttribute`.
  `$text` → `textContent`, `$class` appends, `$unsafeHTML` is the raw-HTML
  opt-in. `$innerHTML`, `$outerHTML`, `$on*` throw; bound URL attributes pass a
  scheme allowlist.
- `$`/`*` read a function export as a computed value. An `action()` read that
  way throws at wire time (it would loop); a plain function can't be told
  apart from a computed value.

**R4. Events: the action is the event's default action.** For
`@click="save"`, the action resolves at wire time. On click, a bubbling,
cancelable `CustomEvent('save')` is dispatched from the element; if no
listener called `preventDefault()`, the action runs through `action()`. So
parents can observe or veto, and a name with no action is still a signal
outward. `?prevent`/`?stop`/`?immediate` apply to the native event and are
never implied. Each binding guards its own dispatch, so any cycle
(`@click="click"`) terminates and a same-name relay (`@save="save"` on a
child wrapper) works.

**R5. One cell, one scope.** `Cells` (`reactivity.ts`) is the only
observable: a cell is `{ read, value, subs }`, re-read on flush, published
only on `Object.is` change. `Scope` is the only name scope: a lookup plus its
cells. A `ComponentRuntime` is a `Scope` looking names up on the instance,
then the module; a `*list` row is a `Scope` looking them up on its item.
Either way a function is a computed value, called with no args on read.
`flush()` visits `Cells.live` (sets with at least one subscriber).
Consequences: a field edited in place shows up on the next flush; a binding
that reads an array or object needs a new reference (`todos = [...todos, x]`).

**R6. One owner tree.** A `BindingContext` `{ wrapper, scope, parent,
unsubs }` is both a name scope and a lifetime owner. `unsubs` holds
everything it owns — subscriptions, listeners, inserted DOM, child
disposers — so disposing a context disposes its subtree. Three kinds: root
(`wrapper._unsubs`, factory cleanups included), row, block.

**R7. Directives are the effect primitive.** A handler gets a
`DirectiveContext` (the parsed address + `el`, `ctx`, `wake`, `cleanup`,
`block()`, `row(item)`) and returns an updater. `block()` and `row(item)`
create child owners. The built-ins in `directives.ts` import only public
types — the extensibility lock. If a built-in ever needs something private,
the API is incomplete. A handler with `alias = true` also accepts
`*name="item of list"` (`wire` splits it; `*for` is `*list` registered under
a second name): each `row(item)` it creates names the item, and a bare name
inside the row sees only that name — `./` still reads fields. Any other
directive given the form throws.

**R8. Every param has an owner.** A directive declares the params it reads
(`listDirective.params = ['key']`); `@` owns its modifiers; every other param
must be a registered formatter, or wiring throws.

**R9. Registries refuse what can't work.** `DW_DIRECTIVES` / `DW_FORMATTERS`
are `Map`s whose `set` throws on an unreachable name (uppercase directive
names; formatter names with URL delimiters) or a taken one
(`customElements.define` semantics; `delete` first to replace).

---

## 3. Reading guide

Read top to bottom. There are no runtime import cycles: each file imports
only files above it, except that `engine.ts` registers the built-ins from
`directives.ts` (which in turn imports only engine *types*).

| File | Lines | What it is |
| --- | --- | --- |
| `utils.ts` | ~100 | `pURL` (R1), path helpers, `Registry` (R9), DOM one-liners (`q`, `on`, `emit`) |
| `reactivity.ts` | ~190 | `Cells` and `Scope` (R5), `flush`, `action`, `isAction` |
| `formatters.ts` | ~150 | the `?param` pipeline (R8) and built-in formatters; leaf code |
| `bind.ts` | ~120 | `$` writes (R3): property match, attribute fallback, security sinks; leaf code |
| `engine.ts` | ~340 | types; owner tree (R6); rows; `resolve` (R2); `wire` incl. events (R4); `wake`; `DW_DIRECTIVES` |
| `directives.ts` | ~135 | `*list` (also `*for`), `*if`, `*src` on the public API (R7) |
| `component.ts` | ~35 | component types; `ComponentRuntime`, the module + instance `Scope` |
| `element.ts` | ~335 | `<data-wrapper>`: loader, props, slots, connect/disconnect |
| `index.ts` | ~25 | public exports |

The shortest path to the whole model: `reactivity.ts`, then `engine.ts`. `formatters.ts` and `bind.ts` can be skimmed.

### Lifecycle

`<data-wrapper src>` connects → `load()` (`element.ts`):

1. Same-origin check on the view URL.
2. Resolve `src` query entries into frozen `props` (R2, props policy).
3. Fetch the view HTML into a `<template>`.
4. Find the single `script[type=module][data-module]`; inject an import map
   naming it (Blob URL for inline scripts); import it, falling back to
   es-module-shims via `data-shim-src`.
5. Run the default-export factory, if any, with
   `{ wrapper, url, params, props, slots, cleanup }` → instance.
6. Swap the content in, create the `ComponentRuntime`, and `wake()`.

`wake(root, ctx)` walks elements, including SVG, stopping at child wrappers,
marks wired ones `_live`, and `wire()`s each token attribute. Nested `src`
wrappers are loaded by the parent's wake so they get its context for props.
Disconnect teardown waits a microtask so DOM moves don't destroy the
component.
Each load has a per-wrapper version. A newer load or a completed disconnect
invalidates older fetch/import work, so only the current load can replace the
wrapper's DOM. A DOM move within the same task keeps the pending load valid.

---

## 4. Decisions

Ratified by the user:

- **Static fallback is a feature, and keeps its warning** (2026-10-19).
- **No token collapse** (2026-10-19). R3.
- **`@` scope and dispatch** (2026-10-19). R4; `?prevent` stays explicit.
- **`$` writes a matching property, else an attribute; no throw**
  (2026-10-19). R3.
- **One engine** — rows pull like runtimes (2026-10-19). R5.
- **A `@` name that isn't a function dispatches only, with a warning**
  (2026-10-19). The warning says whether the name is missing or not a
  function, so a row field shadowing an action is visible.
- **`*list` / `*if` clone one root element** (2026-10-21). Keeps cleanup
  simple; extra roots are dropped.
- **No shallow compare in `*list`** (2026-10-21). A computed list
  reconciles each flush, but an unchanged reconcile writes no DOM; the
  `Object.is` rule stays unmodified.
- **`*for="item of list"` names row items** (2026-10-21). Same handler as
  `*list`; with a name, bare names see only the name (as in `for…of`), so a
  field can't shadow a component name and nested rows don't need `../`.
- **Simplicity over speed** (2026-10-21): fastest to understand, fast
  enough to render, no needless compute.

## 5. Known limits

- Flush cost is O(live bindings) per action, rows included.
- A computed value is called once per distinct bound path per flush
  (`cart/total` and `cart/count` each call `cart()`).
- SVG structural templates are not yet supported; SVG `$xlink:href` bindings
  throw and `$href` is supported.
- Not modeled: async loading states, error boundaries, SSR, module unloading
  (import maps and the module registry are permanent by ES-module design).

---

## 6. History: the pre-1.0 refactor

Mapped 2026-10-19 (current → ideal → gap), closed in five steps.

| Step | Ticket | Closed |
| --- | --- | --- |
| 1 | 031 | Scope re-derived from raw strings in 7+ helpers; 6-arg `resolveSource`; `@` bypassed resolution (no row actions, silent typos, no interception); name-keyed loop guard blocked same-name relays |
| 2 | 032 | Four cleanup structures (`_unsubs`, `row.unsubs`, `liveUnsubs`, `_listCache`); sibling `*list`s sharing one cache |
| 3 | 033 | Re-rendering custom directives leaked bindings; built-ins on private API; unknown params silently dropped |
| 4 | 034 | Rows pushed every field unconditionally while runtimes pulled with `Object.is`; `Station` folded into `Cells` |
| 5 | 035 | Registries accepted unreachable/duplicate names; `$readOnly` became `setAttribute('readonly', …)`; "reassign, don't mutate" unstated; stale literal-prop docs |
| — | — | `action()` read by `$`/`*` now throws; lib split into one file per concern, no import cycles (2026-10-21) |
| — | 038 | Added `*for="item of list"`: named row items, primitive lists, no `../` for nested rows |
| — | 037 | Rows and runtimes were two scope shapes (row functions rendered as source text); non-name and root misses were silent; dead `_key` row attribute |

Migration: the three consumers (this site, `csbhi`, `gilansalehi.github.io`)
upgrade in unison. The 2026-10-19 scan found no same-name relays, no
camelCase `$` props beyond `$unsafeHTML`, row `$value` only in the delisted
Theme Studio, and only verb-named `@` actions.
