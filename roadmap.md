# Roadmap

## Performance and the field guide

Develop data-wrapper apps without a build step. Add an optional release tool that
turns the documentation site into an installable, offline-capable field guide,
then make the same tool useful for other data-wrapper apps. Keep the runtime
small and use measurements to decide which optimizations belong in it.

### 1. Establish a performance baseline

**1a. Validate list diagnostics — complete.** Run `bun run bench:diagnose`, review the
operation counts and resulting row order for remove, append, replace, and both
swap patterns at 100, 1,000, and 10,000 rows. Correct the diagnostic if needed.
Its mutation records are not a direct count of property writes; add a reliable
write count only if it helps answer a specific question. Keep instrumentation
out of timed runs. Done when the browser run succeeds and its findings are
recorded.

**1b. Preserve the comparison baseline — complete.** Verify all nine keyed CPU operations
for data-wrapper, React Hooks, and VanillaJS in `bun run bench:quick` and
`bun run bench`. Keep latest medians, samples, browser, harness version, and
sample counts available on the Comparison page; label results as local, not an
official ranking. Done when a full run and its provenance can be inspected.

**1c. Profile row creation — complete.** Capture a browser profile for 1,000 and 10,000
rows and identify the measured cost of cloning, binding setup, insertion, and
browser rendering where the profile permits. Record unknowns as well as the
leading costs. Done when the evidence points to the next useful experiment.

**1d. Measure unrelated binding scaling — initial run complete.** Create a reproducible workload that
changes one component while varying the number of unrelated live bindings.
Record action latency and samples at several sizes, with browser and hardware
details. Done when we can see how global flush cost grows.

**1e. Measure memory and cleanup — initial run complete.** Exercise repeated create, update, and clear
cycles and compare retained memory after cleanup. Record collection and browser
limitations. Done when the procedure and results can reveal sustained growth.

**1f. Measure site startup and nested view loading — initial run complete.** Capture first load and a
repeat visit, including network requests and timing for the field guide's nested
views. Document browser, machine, cache state, and network conditions. Done when
we have a reproducible baseline for the future PWA release.

**1g. Establish regression checks — complete.** Add focused correctness and scaling checks
where the earlier measurements justify them. Keep performance runs separate
from the fast correctness suite, and avoid machine-sensitive timing gates until
their variability is understood. Summarize the baseline and priorities.

### 2. Improve measured bottlenecks

- **Removal implemented and measured:** deleting an early row now causes one
  removal and no survivor moves in the diagnostic. A quick benchmark showed
  19.4 ms versus 124.5 ms in the earlier full run; sample counts and conditions
  differ, so the exact improvement is approximate.
- **Distant swap implemented; measurement pending:** the directive recognizes a
  direct exchange of two keys and has a node-identity and move-count regression
  test. Rerun `bun test tests/core.test.ts`, `bun run bench:diagnose`, and
  `bun run bench:quick` to verify the current build. The last recorded diagnostic
  predates this change and showed 997 moves at 1,000 rows.
- Defer retained-row refresh, binding parsing, and global reactivity changes
  until further measurements justify their complexity.

### 3. Release tool and field guide proof of concept

Develop the site as ordinary HTML and data-wrapper views. The release build
should bundle the view graph and compile binding addresses and templates into
minified JavaScript so known views do not require runtime template requests or
pURL parsing. Preserve observable behavior and test compiled output against
the development site. Offline installation and caching remain release features,
not requirements during development.

- **3a. Inventory and compiler contract:** map the field guide's entry pages,
  views, inline and external modules, named imports, assets, dynamic `*src`
  values, directives, and formatters. Define supported compilation semantics,
  diagnostics for unresolved dynamic views, and parity tests before choosing a
  compilation strategy. The site already has a manifest and 192/512 icons.
- **3b. Compile a representative view:** produce a minified release artifact
  without runtime pURL parsing or template fetch for that view. Exercise events,
  updates, list identity, cleanup, and nested views against the unbuilt version.
- **3c. Build the field guide:** bundle its reachable views and modules into a
  separate release directory. Validate static and explicitly configured dynamic
  view dependencies and report missing assets. Preserve module sharing and
  custom directive and formatter behavior, or fail clearly if unsupported.
- **3d. PWA packaging:** configure app name, icons, start URL, scope, deployment
  base path, app version, and offline asset selection. Generate a manifest,
  service worker, and registration with versioned cache contents. Keep the app
  version independent of the framework package version. The current site uses
  root-relative URLs, so subpath support requires explicit handling and tests.
- Define cache updates and rollback behavior: do not strand an open page with
  mixed versions; remove only caches owned by this app; keep an old working
  release if the new one fails to install. Treat dynamic API data and writes
  separately from the static app shell, with an explicit offline fallback.
- Verify installation requirements and browser differences, then test an initial
  online visit, offline reload and navigation, fetched views, release upgrade,
  failed upgrade, and a non-root deployment. Service workers require a secure
  context or localhost. Test the generated output as well as the development
  site.
- Dogfood on the public site as a self-contained field guide. Confirm that
  normal browser visits remain useful, and document exactly what works offline.
  Keep deployment and publishing as separate release actions.

### 4. Generalize from the proof of concept

- Extract app-specific assumptions from the tool, document configuration and
  versioning, and try it on a second data-wrapper app. Decide whether it is a
  script or companion package based on that experience.
- Add optional release optimizations only when startup or runtime measurements
  show a benefit. Maintain the no-build development path.

## Post-alpha follow-ups

Fast-follows after the alpha release. These are not required before publishing
the first npm package, but they are the next places to invest once the package
can be consumed from another project.

## Security

- Configurable source policy for trusted origins and same-origin path prefixes.
  Alpha is same-origin-only for `<data-wrapper src>`.
- UGC-safe rendering story: sanitization guidance, safe raw-HTML policy, and
  tests against hostile content.
- Third-party component loading, if it becomes a real use case.
- CSS-injection hardening for hostile content.
- Trusted Types compatibility with `require-trusted-types-for 'script'`.
- Strict-CSP-compatible authoring mode, likely with external component modules
  and a nonce or static import-map story.

## Runtime

- Assess whether legacy SVG `xlink:href` is needed; SVG bindings, events,
  lists, and conditionals are implemented (ticket 039). View composition via
  `*src` belongs on data-wrapper components, not SVG templates.
- Lifecycle events for post-wake DOM setup, such as `@wake` or `@dw:wake`, if a
  real component needs chart/editor/observer setup.
- Revisit blob module URL lifetime if module churn becomes a real scenario.
- Consider an explicit controlled-input shorthand only after repeated usage
  proves the ordinary `@input` + `$value` pattern is too verbose.

## Package And Docs

- TypeScript declaration output once the public TypeScript surface is stable.
- Generated technical info page data for package metadata, public exports, and
  size reports.
- Changelog and release cadence once there are real published releases.
- Browser smoke coverage for built dist artifacts and public examples.

## Test Hygiene

- De-duplicate shared test helpers across the contract test files.
- Keep tests contract-focused so internal refactors can continue without
  rewriting implementation-coupled assertions.
