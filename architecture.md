# Architecture map: current state → ideal state → gap

Status: **draft for ratification** (Claude, 2026-10-19). No code changes until
the user signs off on the ideal state and the sequence. Line references are
against `main` at `9e1afe2`; anything marked *reasoned* was read from source,
not run.

Scope: the reactivity and data model of `src/lib/` — how values are named,
resolved, observed, changed, and torn down. The loader (fetch, import maps,
shim) and the security sinks are out of scope except where they touch the
model.

---

## 1. The model, zoomed out

Comparing against React makes the shape obvious.

| Concern | React | data-wrapper today |
| --- | --- | --- |
| State lives in | `useState` per instance; store libs for shared state | ES module exports (shared), factory instance (per wrapper), row items (per `*list` row) |
| Write signal | `setState(next)` — the write *is* the signal | plain assignment, then a *separate* signal: `action()` / `flush()` |
| Change detection | `Object.is` bail-out; immutable updates required | `Object.is` per binding — **same rule**, never stated as "reassign, don't mutate" |
| Derivation | expressions in render; `useMemo` | function exports, called with no args on every flush |
| Unit of re-execution | component render → VDOM diff | one reader per bound name per runtime; no diff needed |
| What re-runs on a write | the subtree under the component that called `setState` | every bound name in every runtime (global poll) |
| Effects + cleanup | `useEffect` returns cleanup; owned by the fiber | directives (value → DOM) and `factory.cleanup` (lifetime); no general owner |
| Ownership tree | the fiber tree | four parallel cleanup structures (§2.4) |
| Context | `createContext` / `useContext` | the lexical scope ladder |
| Lists | `key` prop | `?key=`, default `id` |
| Data down / events up | props + callback props | `src` query → `props`; DOM `CustomEvent`s bubble up |
| Composition | `children`, portals | slots + `*src` |
| Async / errors | Suspense, error boundaries | no loading state; load errors throw uncaught |

**The one-line read:** data-wrapper has React's *rules* (immutable updates,
keys, data down / events up) on AngularJS's *engine* (an explicit `$apply` —
here `action` — triggers a global dirty-check). That combination is deliberate
and good: it's what lets a plain `export let count` be state. The engine is not
the problem. The problem is that the engine is implemented **twice**, the
binding address is parsed **piecemeal**, and lifetimes are tracked in **four
places**. Those are the gaps below.

The second read: **a directive is `useEffect` bound to an element** — value
in, DOM out, cleanup on teardown. Locking extensibility and simplifying
ownership are the same job.

---

## 2. Current state

### 2.1 Addressing — one parser, many re-parsers

`pURL` (`utils.ts:14-27`) parses a binding into
`{ path, isRel, parent, params, host, protocol }`. It does **not** say which
scope the binding targets, so every consumer re-derives that from the raw
string:

- `BARE_PATH`, `BARE_BINDING` regexes (`engine.ts:363-364`)
- `isCrossWrapperBinding`, `isRootBinding`, `isReservedProtocol`
  (`engine.ts:390-397`), duplicated as `isCrossWrapperInputExpression`,
  `isReservedInputProtocol` (`element.ts:134-138`)
- `canFallbackToStatic` (`engine.ts:435-438`)

That's why `resolveSource` takes six positional args
(`ctx, path, isRel, parent, raw, host` — `engine.ts:404-411`): it is being
handed the parse *and* the raw string to re-parse.

### 2.2 Resolution — one resolver, three entry paths

- `$` and `*` → `resolveBinding` → `resolveSource` + static fallback
  (`engine.ts:440-457`).
- `@` → **does not resolve.** It emits a `CustomEvent` named after the path,
  and separately asks the *runtime only* (`activateAction`,
  `component.ts:120-155`) to listen for that name on the wrapper root
  (`engine.ts:478-494`). Rows, `./`, `../` never participate; a misspelled
  action falls through silently to a bare event (quibble 8). The runtime
  ignores events from inside nested child wrappers (`component.ts:137-141`),
  so actions are already owner-scoped; the event itself keeps bubbling to
  page-level listeners.
- `@` loop guard: a listener skips any `CustomEvent` whose type equals its own
  action name (`engine.ts:481`, added in `ea53b67` so `@click="click"` runs
  once — contract test in `tests/core.test.ts`). The guard is keyed on the
  *name*, not the dispatcher, so it also blocks a legitimate relay: a parent's
  `@save="save"` on a child `<data-wrapper>` never fires for the child's
  `save` event. *(reasoned)*
- props → `resolveInputAssignment` calls `resolveSource` directly and adds its
  own miss policy (`element.ts:147-164`).

Three miss policies: static literal + warn (`$`/`*`), silent event (`@`),
static literal + JSON parse, no warn (props).

### 2.3 Change propagation — two engines

- **Pull (runtimes).** `ComponentRuntime` keeps one `Output {read, value}`
  per bound name; `flush()` re-reads all of them and publishes those that
  changed by `Object.is` (`component.ts:101-118`). `flush()` is global across
  `ComponentRuntime.all` (`component.ts:198-200`).
- **Push (rows).** A row's fields live in `row.subs`, a separate `Station`.
  When the list re-reconciles, existing rows republish **every** channel
  **unconditionally** — no `Object.is` (`engine.ts:605-606`).
- **Static** sources (`engine.ts:430-433`) never change.

So "when does my DOM update" has two answers depending on whether the binding
sits in a row.

### 2.4 Ownership and cleanup — four structures

| Structure | Owns | Where |
| --- | --- | --- |
| `wrapper._unsubs` | root bindings + factory cleanups | `element.ts:305`, `engine.ts:62` |
| `row.unsubs` | one row's bindings | `engine.ts:9, 65` |
| `liveUnsubs` | an `*if`/`*src` block | `engine.ts:661, 713` |
| `wrapper._listCache` | every row of every list, keyed by container | `engine.ts:631-638`, walked again in `unwake` (`engine.ts:116-117`) |

`BindingContext` (`engine.ts:13-18`) conflates three things: name scope,
lifetime owner (`unsubs`), and the wrapper. Only `rootContext` is public in
spirit; `childContext` and `blockContext` are private, so custom directives
can't make owners (`docs/directives.html:108-114`). Consequences:

- A custom directive that re-renders DOM wakes it onto its *owner's* list —
  subscriptions accumulate until the wrapper dies. *(reasoned,
  `engine.ts:516-517`)*
- `_listCache` duplicates what `*list`'s own `cleanup` already does, and being
  keyed by container, two sibling `*list` templates under one parent share a
  cache and delete each other's rows. *(reasoned, `engine.ts:613-618, 631`)*
- Ref-counting lives in two more places: runtime outputs vanish when their
  station channel empties (`component.ts:92-97`), actions are ref-counted
  (`component.ts:148-154`).

### 2.5 Effects / extensibility

- `DW_DIRECTIVES` and `DW_FORMATTERS` are bare `Map`s — no validation on `set`.
- Built-ins use private machinery (§2.4), so the public API can't express them.
- Query params have no owner: `formatter()` hard-codes a skip list
  (`key`, `prevent`, `stop`, `immediate`) and silently drops anything unknown
  (`engine.ts:368-376`).
- The HTML parser lowercases attribute names, so camelCase directive names
  never match and `$ariaLabel` silently becomes `setAttribute('arialabel')`.
  `PROP_ALIASES` papers over one case (`engine.ts:269-274`).
- `$`, `@`, `*` are three separate branches of `wire()` (`engine.ts:478-522`).

### 2.6 Write signal and derivation

- `action(fn)` → microtask-coalesced global flush, again after a returned
  Promise settles (`component.ts:221-242`). Sound.
- Function exports are both computed values and actions; `action()` already
  marks its output with a symbol (`component.ts:211, 233`), so `$`-binding an
  action is detectable. Deprioritized by the user (2026-10-19).
- In-place mutation is invisible to `Object.is`; `docs/reactivity.html:32`
  says "mutate your state", which is wrong for arrays/objects.

### 2.7 Doc drift spotted while mapping

`?start=5` props: code JSON-parses literals to `5` (`element.ts:142-145,
182-184`), `docs/factory.html:119` and `tests/inputs.test.ts:127` agree;
README ("the prop is a static string") and `testing.md` (`"5"`) are stale.

---

## 3. Ideal state

Eight properties. Each is a collapse, not an addition.

**I1. One address.** `pURL` parses a binding string once into a typed
address: `{ scope, path, params, protocol }` where `scope` is one of
`lexical | row(depth) | root | wrapper(id) | reserved`. Nothing downstream
looks at the raw string again. pURLs stay the under-the-hood grammar; the
three tokens are the surface.

**I2. One resolver.** `resolve(ctx, address) → Source | miss`. `$`, `*`, `@`,
and props all go through it, with one miss policy per consumer stated in one
place. `@` resolves lexically like everything else (row → outer rows →
instance → module), so `@click="./toggle"` on a row works.

**I2a. Events: the action is the event's default action** *(ratified
2026-10-19)*. This is the platform's own model — a `<form>` dispatches
`submit`, any number of listeners observe it, and the submission happens
unless one calls `preventDefault()`. For `@click="save"`:

```js
// wire time: handler = resolve(ctx, address)   — may be null
// event time:
const ev = new CustomEvent('save', { bubbles: true, cancelable: true, detail });
if (el.dispatchEvent(ev) && handler) action(handler)(ev);
```

- **The event always bubbles.** Multiple observers, parent `@save` listeners,
  and plain `addEventListener` code keep working — data-wrapper supplements
  DOM events, it doesn't replace them.
- **Ancestors can intercept.** `preventDefault()` on the action event vetoes
  the action (confirm-before-delete). New capability; today has none.
- **Exactly one mutator, known at wire time.** Observers are explicit `@`
  declarations or plain listeners; an implicit name collision can't run a
  second handler. `activateAction`, its ref-counting, and the root guard
  (`component.ts:120-155`) go away.
- **Unresolved name → warn, still dispatch.** No handler is either a typo or
  an intentional child-to-parent signal; the event goes out either way and a
  `console.warn` names the binding (closes quibble 8).
- **Native defaults are untouched.** `@submit="handleSubmit?prevent"` stays
  the idiom; the modifier is explicit, no event gets an implied `?prevent`
  (user, 2026-10-19).
- **Loop guard: per-binding re-entrancy, not name matching.** Dispatch is
  synchronous, so each `@` binding sets a `dispatching` flag around its own
  `dispatchEvent` and ignores events that arrive while it is set. Any cycle
  (`@click="click"`, or `@a="b" @b="a"` on one element) must re-enter a
  binding mid-dispatch, so all cycles terminate. Unlike today's name-keyed
  guard, a parent's `@save="save"` relay on a child wrapper works: the child's
  event arrives with the flag clear, the parent dispatches its own `save`,
  and its own listener skips that one.

**I3. One cell.** Everything observable is a cell `{ read, value, subs }`,
re-read on flush and published only on `Object.is` change. Runtime outputs and
row fields are the same structure; a row is just a cell set whose reader is
`readPath(row.item, path)`. Reconcile updates `row.item`; the flush loop does
the rest. One answer to "when does my DOM update".

**I4. One owner tree.** Every context is an owner `{ parent, scope?,
disposers, children }`; `dispose()` is recursive. Wrapper root, row, and block
are the only kinds. `_listCache`, `_unsubs`, `factoryUnsubs`, `liveUnsubs`
disappear into it. Name scope rides on the same node (a block simply
contributes no names) — the tree we have, made complete.

**I5. Directives are the effect primitive, and the built-ins prove it.**
`DirectiveContext` gains `ctx.block()` → `{ ctx, dispose }` and
`ctx.row(item)` → `{ ctx, update(item), dispose }`. `*list`, `*if`, `*src`
are written against the public API only. **This is the extensibility lock
criterion.** The three tokens stay distinct (user, 2026-10-19): `$` writes to
the node, `*` alters the DOM, `@` triggers an action. They share the address
and the resolver, not a handler table.

**I6. Params have owners.** Event modifiers, `key`, and directive-declared
params are consumed first; every remaining param must be a registered
formatter or it throws.

**I7. Registries validate.** `DW_DIRECTIVES` / `DW_FORMATTERS` keep the `Map`
API but `set()` throws on names no binding can reach and on redefinition —
`customElements.define` semantics. Directive names come from attribute names,
so uppercase is unreachable; formatter names are query-param keys, which keep
their case, so only URL delimiters are unreachable there (refined in ticket
035).

**I7a. `$name` → property if one matches, else attribute** (user,
2026-10-19). The parser hands us `$ariaLabel` as `arialabel`. `$` looks the
name up case-insensitively among the element's properties (`ariaLabel`,
`tabIndex`, `readOnly`, `textContent` via `text`) and writes the property if
one matches; otherwise `setAttribute` — the predominant case outside a few
special props. No throw, no hand-kept camelCase table. (SVG's case-sensitive
attributes such as `viewBox` belong to `feat/timer-widget`.)

**I8. Keep the engine; state its rule.** `action`/`flush` + global
`Object.is` dirty-check stays — it's what makes plain `let` exports state.
Docs state React's rule plainly: reassign, don't mutate.

---

## 4. Gap

| # | Gap | Ideal | Evidence | Kind | Depends on |
| --- | --- | --- | --- | --- | --- |
| G1 | Binding scope re-derived from raw string in 7+ helpers across 2 files | I1 | §2.1 | DRY | — |
| G2 | `resolveSource` has 6 positional args; 3 entry paths, 3 miss policies | I2 | §2.2 | DRY | G1 |
| G3 | `@` bypasses resolution; misspelled actions silent; no interception; no row actions | I2, I2a | `engine.ts:478-494`, `component.ts:120-155` | loud-fail / DRY | G2 |
| G3a | Name-keyed loop guard blocks same-name relay *(reasoned)* | I2a | `engine.ts:481` | bug | G3 |
| G4 | Four cleanup structures; `BindingContext` conflates scope/owner/wrapper | I4 | §2.4 | DRY | — |
| G5 | Sibling `*list`s in one container share a cache *(reasoned — confirm with a test)* | I4 | `engine.ts:631` | bug | G4 |
| G6 | Custom directives can't create owners → re-render leaks *(reasoned)* | I4, I5 | `engine.ts:516-517` | bug | G4 |
| G7 | Built-ins use private API; no row/block contexts for users | I5 | `docs/directives.html:108-114` | extensibility | G4 |
| G8 | Rows push unconditionally; runtimes pull with `Object.is` | I3 | `engine.ts:605-606` vs `component.ts:110` | DRY | G4 |
| G9 | Unknown params silently dropped; params unowned | I6 | `engine.ts:368-376` | loud-fail | G7 |
| G10 | Registries accept unmatchable / overriding names | I7 | `engine.ts:139, 229` | loud-fail | — |
| G11 | camelCase `$prop` silently becomes a lowercase attribute | I7a | `engine.ts:269-274, 324-325` | loud-fail | — |
| G12 | "Reassign, don't mutate" unstated; reactivity doc says "mutate" | I8 | `docs/reactivity.html:32` | docs | — |
| G13 | README / testing.md describe literal props as strings | — | §2.7 | docs | — |
| — | `$`-bound action detection | — | `component.ts:211` | deferred by user | — |

## 5. Proposed sequence

Each step keeps `bun run review` green and lands the docs that become true.

1. **Address + resolver + event model (G1–G3a).** *Done — ticket 031,
   `bun run review` green 2026-10-20.*
2. **Owner tree (G4, G5).** *Done — ticket 032, 79 tests green 2026-10-20.* Every
   context owns its subscriptions, inserted DOM, and child contexts;
   `_listCache` is gone. G6 (custom directives can't create owners) needs the
   public `block()`/`row()` API, so it moves to step 3.
3. **Directive API + port built-ins (G6, G7, G9).** *Done — ticket 033
   (2026-10-20); built-ins live in `directives.ts` on the public API.* Extensibility is locked when
   `*list`/`*if`/`*src` import nothing private.
4. **One cell (G8).** *Done — ticket 034 (2026-10-20).* `Cells` is the
   one observable; runtimes and rows are both cell sets.
5. **Loud registries + docs (G10–G13).** *Implemented — ticket 035
   (2026-10-20).*

Note: you asked for extensibility first. It's step 3 here because it can't be
expressed until the owner tree exists — steps 1–2 are its foundations, not a
detour.

## 6. Decisions and open questions

Ratified by the user, 2026-10-19:

1. **Static fallback is a feature.** An unresolved `$text="Hello"` renders
   `Hello`.
2. **`@` scope** — I2/I2a: resolves lexically, always bubbles, the action runs
   as the event's default action; `?prevent` stays explicit.
3. **No token collapse.** `$` writes to the node, `*` alters the DOM, `@`
   triggers an action (I5).
4. **camelCase props alias; unmatched throws** (I7a).
5. **One engine** — rows pull like runtimes (I3).
6. **Signal-only `@` warns.** Fine as is.

7. **Static fallback keeps its warning** (`engine.ts:459-461`).
8. **`$` writes a matching property, else an attribute; no throw** (I7a).
9. **A `@` name that doesn't resolve to a function has no handler.** The event
   is dispatched and keeps bubbling — e.g. so a form component's parent can
   listen for it — with the Q6 warning. Same path whether the name is
   missing or resolves to a non-function (the warning names which), so a row
   field shadowing an action is visible in the console, not silent.

### Migration

No compatibility constraint: the three consumers (this site, `csbhi`,
`gilansalehi.github.io`, all under `~/Desktop/Projects/`) have one owner and
upgrade in unison. Pre-alpha — lock in the good parts, not the current shape.

Scan of all three (2026-10-19) for the behavior changes:

- **Same-name `@x="x"` relays (G3a):** none.
- **Row `$value="./…"` on inputs (I3 stops resetting unchanged values):** two,
  both in the delisted `site/views/theme-studio/studio.html:212, 219`.
- **camelCase `$` props (I7a):** only `$unsafeHTML`, already aliased.
- **`@` names:** 48 bindings, all verb-named actions (`toggleMenu`,
  `previewEvidence`, `setColor`, …) — row-field shadowing is unlikely.

## Not modeled (deliberately out of scope for this pass)

Loading states for async views (no Suspense analogue), error boundaries, SSR,
and module unloading (the module registry and injected import maps are
permanent by ES-module design — `element.ts:30, 124-127`).
