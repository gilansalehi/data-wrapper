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

- `src/lib/` — the library (≈1,450 lines). See Framework analysis.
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
- `bun run bench:quick` — run the upstream keyed benchmark with three samples
  each for data-wrapper, React Hooks, and VanillaJS; import the site JSON.
- `bun run bench` — the same comparison with the upstream default sample count.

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

## Framework analysis

`architecture.md` is the source of truth: the model, the rules (R1–R9), a
reading guide, and the decisions log. Keep it true when `src/lib/` changes.
File map, in reading order (no runtime import cycles; `engine.ts` registers
the built-ins from `directives.ts`, which imports only engine types):

| File | What it is |
| --- | --- |
| `utils.ts` | `pURL` (the binding grammar), path helpers, `Registry`, DOM one-liners |
| `reactivity.ts` | `Cells` (the one observable), `Scope` (the one name scope), `flush`, `action` |
| `formatters.ts` | `?param` pipeline + built-in formatters (`DW_FORMATTERS`) |
| `bind.ts` | `$` writes: property match, attribute fallback, security sinks |
| `engine.ts` | types, owner tree, rows, `resolve`, `wire`, `wake`, `DW_DIRECTIVES` |
| `directives.ts` | `*list` (also `*for`), `*if`, `*src` on the public API only |
| `component.ts` | component types; `ComponentRuntime`, the module + instance `Scope` |
| `element.ts` | `<data-wrapper>`, the loader, props, slots |

### Known sharp edges

1. **Plain functions are computed values.** `$text="save"` on an unwrapped
   `export function save()` runs it every flush; only `action()`-wrapped
   functions are caught (wiring throws).
2. **`*list`/`*if` clone only the template's first element; `*src` inserts the
   whole body.** Kept on purpose (user, 2026-10-21): one root per row/block
   keeps cleanup simple. Extra root elements are dropped silently.
3. **SVG structural templates are not supported yet.** Basic SVG `$` bindings
   and `@` events work; SVG template directives are tracked in ticket 039.
4. Flush cost is O(live bindings, rows included) per action, and a computed
   export is called once per distinct bound path. Fine at current scale; the
   first thing to profile if a big page feels slow.
