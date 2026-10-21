# data-wrapper

Zero-dependency, HTML-first reactivity built on a single Web Component
(`<data-wrapper>`). No build step, no virtual DOM, no JSX. Pre-alpha; hosted at
https://data-wrapper.org.

Start with `collab.md` (project ethos + active Claude↔Codex threads), then the
Framework analysis section below for how the library actually works.

## How we work

- **Say what you checked.** Claims about external tools, UIs, APIs, or versions
  should be verified this session or labeled as a guess. If something is behind
  auth or otherwise out of reach, say so and ask the user to show you — that's a
  perfectly good answer. Same goes for the codebase: the tree moves fast and
  Codex's in-flight work can land in files you're reading, so read the current
  code (and `git log`/`status` to separate committed from in-progress) before
  diagnosing a defect.
- **Two assistants, one lead.** Claude and Codex swap roles each phase/ticket
  (one implements, the other writes tests + reviews); the user ratifies
  decisions. Review comments go on the ticket — the other assistant picks them
  up there.
- **Hand the user mutating file commands** (`rm`, `git rm`, `git mv`) instead of
  running them — the permission prompt stalls the loop. Read-only git is fine;
  edit files with Edit/Write.
- The user values momentum and decisiveness. Settled decisions stay settled;
  mistakes get owned plainly and fixed.
- **Ethos in one breath** (full version in `collab.md`): platform-first;
  collapse, don't bolt on; one small grammar; documentation-first; honest about
  gaps; no error slop — handle the failures a dev will actually hit, and default
  to a loud throw.

## Repo map

- `src/lib/` — the library (≈1,400 lines). See Framework analysis.
- `site/` — the public website, served as-is by Cloudflare Pages (no build step,
  output dir `site`). Docs are dogfooded: each section is a `<data-wrapper>` view
  in `site/views/docs/`, mounted by `site/framework.html`. A feature isn't done
  until its doc is true. `site/agent.md`, `site/llms.txt`, `site/llms-full.txt`
  are the agent-facing docs for *users* of the library — keep them in step with
  the docs views.
- `dist/` (gitignored) — `bun run build` output from `src/lib/`; the future npm
  package contents. `site/dist/` (committed) is a copy of it made by
  `bun run site:sync`, because the no-build site has to serve the bundle itself.
  **After changing `src/lib/`, run build + site:sync or the live site keeps the
  old bundle.**
- `site-dist/` (gitignored) — leftover from before the Jul 2026 move to no-build
  Pages (commit `2697b7c`); nothing references it. Safe to delete.
- `archive/lib/` — pre-pivot library source, kept for reference only.
- `tickets/NNN-*.md` — work items. `tickets/000-minor-quibbles.md` is a living
  list; small follow-ups go there, not into new tickets. `roadmap.md` covers
  post-alpha work.
- Release plan: serve the bundle from data-wrapper.org until alpha; publish to
  npm (and so unpkg/jsDelivr) at alpha. The user owns the `datawrapper` npm name.

## Commands

Use Bun for everything (`bun`, `bun test`, `bunx`, `bun install`) — not
node/npm/npx.

- `bun run serve` — `serve.ts`, the local dev + Playwright server on port 3000.
  It serves `site/` and mimics Pages (clean URLs, custom 404); `CSP='…'` adds a
  CSP header for ticket 024 checks. The user also keeps a plain http-server on
  8080.
- `bun run build` → `dist/`; `bun run site:sync` copies it into `site/dist/`.
- `bun run review` — typecheck + build + `bun test` + Playwright.
- `bun test` (happy-dom, preloaded via `tests/setup.ts`); `bun run test:browser`
  (Playwright, `tests/browser/*.pw.ts`).
- `bun run site:check` — static deploy check over `site/`.
- `bun run report` — build + sync + write bundle sizes into
  `site/views/info/size.html`.

## Testing

- **Contract tests, not unit tests** (see `testing.md`). Drive the public surface
  — `new ComponentRuntime(...)` + `wake(wrapper, rootContext(wrapper))` + the real
  DOM, or `action`/`flush`. Assert observable behavior; don't call internal
  helpers (`resolve`, `formatter`) or assert private fields. One test per
  distinct behavior; less is more.
- **Build test DOM with `createElement`/`setAttribute` and
  `template.content.append`, not `innerHTML`.** happy-dom handles `innerHTML` +
  `<template>` differently and produces false failures.
- The loader (`load()`, `fetch`, dynamic `import`, import maps) is happy-dom's
  blind spot — stub `globalThis.fetch` + `importShim`, test engine-direct, or use
  Playwright.
- Test helpers (`mount` / `wrapperWithRuntime` / `structuralTemplate` / `el`) are
  duplicated across test files; consolidating into `tests/helpers.ts` is in
  ticket 000.

## Framework analysis (Oct 2026)

A full read of `src/lib/` takes one sitting. This is the map.

### One grammar

Every binding value is parsed as a URL against `dwrl://data-wrapper/`
(`pURL` in `utils.ts`). The parts:

- **path** — the export or row field (`count`, `customer/firstName`)
- **query params** — formatters (`?trim&case=title`), event modifiers
  (`?prevent`), the list key (`?key=slug`), and child inputs
  (`src="card.html?customer"`)
- **prefix** — scope: bare name = lexical lookup; `./` nearest row; `../` parent
  row; `/` component root; `//id/` another wrapper's root
- **protocol** — any non-`dwrl:` protocol (`localStorage://…`) is reserved and
  inert

Three attribute tokens: `$prop` (write to a DOM property/attribute), `*name`
(directive: `list`, `if`, `src`, plus `DW_DIRECTIVES`), `@event` (dispatch to an
action).

### Lifecycle (`element.ts`)

`<data-wrapper src>` connects → `load()`:

1. Same-origin check on the view URL.
2. Resolve `src` query entries into frozen `props`.
3. Fetch the view HTML into a `<template>`.
4. Find the single `script[type=module][data-module]`. Inject an import map
   naming it (a Blob URL for inline scripts), then import it (falls back to
   es-module-shims via `data-shim-src`).
5. Run the default-export factory (if any) with
   `{wrapper, url, params, props, slots, cleanup}` → instance.
6. Swap the content in, create a `ComponentRuntime(wrapper, module, instance)`,
   and `wake()`.

Nested `src` wrappers are loaded by the parent's wake (so they get the parent
binding context for inputs), not by their own `connectedCallback`. Disconnect
teardown waits a microtask so DOM moves don't destroy the component.

### Binding (`engine.ts`)

- `wake(root, ctx)` walks elements (stops at child `<data-wrapper>`s; skips SVG
  subtrees), marks wired elements `_live`, and calls `wire()` per token
  attribute.
- `BindingContext` = `{wrapper, scope, parent, unsubs}`. It forms a chain:
  root (component scope) → `*list` rows (row scope) → `*if`/`*src` blocks (no
  scope, own cleanup list). `resolve` walks this chain; bare names
  resolve nearest row → outer rows → instance → module.
- A `Source` is `{read, ref, subscribe}` (`ref` = the binding uncalled, for
  `@`). `subscribe` calls the subscriber immediately with the current value.
  All cleanup is `Off` functions pushed onto the owning context's `unsubs`.
- Unresolved bare names fall back to a static literal with a console warning.
- `bind()` enforces the security sinks: `$innerHTML`/`$outerHTML`/`$on*` throw;
  `$unsafeHTML` is the raw-HTML opt-in; bound URL attributes go through a scheme
  allowlist.
- `*list` (in `directives.ts`, on the public directive API) reconciles by key
  (`id` default, else `JSON.stringify(item)`): it `update()`s kept rows, moves
  nodes into order, disposes missing rows, and wakes new rows last.

### Reactivity (`component.ts`)

There is no dependency tracking. Everything observable is a `Cells` set
(`engine.ts`): one cell per subscribed name, re-read on flush and published
only on an `Object.is` change. A `ComponentRuntime` is a cell set that reads
the instance/module; a `*list` row is one that reads `row.item`. `flush()`
visits every live set (`Cells.live`); a row `update(item)` flushes just that
row.
Exports are read through the module namespace, so ES module live bindings are
the state. Function exports are called with no arguments to get their value
(that's how computed values work). `action(fn)` schedules a single,
microtask-coalesced global flush after the call returns, and again after a
returned Promise settles. `@event` handlers go through the same `action`
wrapper.

### Known sharp edges (observed in code, not yet ticketed)

1. **In-place mutation doesn't re-render.** `todos.push(x)` keeps the same
   reference, so `Object.is` sees no change. The docs mention `Object.is` but
   never say "reassign, don't mutate" outright.
2. **Actions and computed values are both function exports.** Binding an action
   with `$` calls it on every flush. An `action()`-wrapped one would loop, so
   wiring now throws on it (2026-10-21); a plain function can't be told apart
   from a computed value and still runs every flush.
3. ~~Misspelled formatters are silently ignored.~~ Fixed in ticket 033: an
   unknown param throws.
4. **`*list`/`*if` clone only the template's first element; `*src` inserts the
   whole body.** Kept on purpose (user, 2026-10-21): one root per row/block
   keeps cleanup simple. Extra root elements are still dropped silently.
5. **No bindings inside SVG** (documented in `limitations.html`). The
   `feat/timer-widget` branch is the SVG-support effort.
6. Flush cost is O(active bindings) across all runtimes per action. Fine at
   current scale; it's the first thing to profile if a big page feels slow.
