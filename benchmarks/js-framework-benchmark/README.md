# Keyed js-framework-benchmark adapter

This adapter uses ordinary data-wrapper `*for`, `$`, and `@` bindings for the [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) table. It passed the upstream keyed identity check and nine CPU workload smoke tests. It has not been submitted to the upstream published results.

From the data-wrapper repository root:

```sh
bun run bench:quick  # three samples per operation
bun run bench        # upstream default of fifteen samples
bun run bench:all    # full comparison and all local diagnostics, sequentially
```

`bench:all` runs the full comparison first, followed by the local trend check,
list diagnostics, creation profiles, flush scaling, memory, and site startup.
It stops if a command fails. The comparison updates `site/data/benchmarks.json`;
the local diagnostics overwrite their latest files in ignored
`benchmarks/results/`, and the local trend check prints its results. Site startup
measures the checked-in `site/dist/` bundle; run `bun run build` and
`bun run site:sync` first if it needs to reflect current library source.

Each command prepares an ignored `.benchmarks/js-framework-benchmark/` checkout on first use, installs the upstream server, driver, and React Hooks adapter dependencies, builds the data-wrapper and React benchmark apps, starts the server, measures data-wrapper, React Hooks, and VanillaJS in the same Chrome session, then updates `site/data/benchmarks.json`. The comparison page reads that checked-in snapshot. Subsequent runs reuse the checkout and dependencies. `bun run bench:setup` prepares everything without measuring.

React and its build tools are dependencies of the upstream `react-hooks` benchmark adapter. The benchmark checkout and its dependencies are development-only and excluded from this repository and the published library bundle. Running `bun i` at the data-wrapper root installs this repository's dependencies; `bun run bench` prepares the separate upstream ones when needed.

Raw upstream results remain in `.benchmarks/js-framework-benchmark/webdriver-ts/results/`. The site JSON retains the median and individual samples for all nine CPU operations. The importer rejects partial or mismatched runs. Set `BENCHMARK_CHECKOUT` to an existing upstream checkout if you want to reuse it, and `BENCH_BROWSER` to override the automatically read Chrome version. Compare results only when frameworks were measured on the same machine, browser, and runner settings.

## List diagnostics

Run `bun run bench:diagnose` to count row insertions, moves, removals, and DOM
mutation records for remove, append, replace, and adjacent and distant swaps at
100, 1,000, and 10,000 rows. The script checks the resulting order and saves
`benchmarks/results/list-diagnostics.json`, including browser and machine details.
It instruments the DOM and does not measure time or compare frameworks. Mutation
records include DOM changes beyond property writes and are not a count of writes.
The append case adds 100 rows; other cases begin with the stated row count.

The 2026-12-08 diagnostic run on Apple M1 / Chromium 147 confirmed that
removing the fourth row moved 96, 996, and 9,996 surviving rows at sizes
100, 1,000, and 10,000 respectively. Distant swaps moved 97, 997, and 9,997
rows; adjacent swaps moved one. Appending inserted 100 rows without moving
existing rows; replacement inserted and removed the expected number of rows.
These are instrumented operation counts, not timing measurements.

After the removal change, the diagnostic reported zero survivor moves and one
removal at each size. The browser benchmark adapter test checks that property
without a timing threshold. Distant swaps still moved 97, 997, and 9,997 rows.

## Row creation CPU profiles

Run `bun run bench:profile` to capture separate Chromium CPU profiles for creating
1,000 and 10,000 rows. It writes `creation-1000.cpuprofile` and
`creation-10000.cpuprofile` under `benchmarks/results/`, alongside JSON summaries
with browser and machine information and the most frequently sampled functions.
Open the CPU profiles in Chrome DevTools' Performance panel to inspect call stacks;
the generated bundle contains inline source maps. The summaries show sampled
self time, including browser or idle samples, rather than full call-tree costs.
Sampling and automation add overhead; these profiles are for locating work, not
comparing benchmark timings. CPU profiles do not break down layout and paint;
use a Performance recording with rendering events for those costs.

On 2026-12-08, profiles captured on an Apple M1 with Chromium 147 showed row
binding setup (`wake`, including its callees) frequently in sampled stacks:
222 of 927 samples for 1,000 rows and 1,886 of 4,858 for 10,000 rows. The
10,000-row profile included `pURL` in 479 stacks, the DOM walk `visit` in 333,
and `cloneNode` in 97. These counts overlap, include automation and idle time,
and do not measure elapsed time or all native work. A large number of samples
were attributed only to `(program)`. The profile supports investigating binding
parsing and walking; it cannot rule out cloning or quantify rendering costs.

## Global flush scaling

Run `bun run bench:flush` to measure a counter action while increasing the
number of unchanged bindings in separate row scopes from 0 to 10,000. Each size
uses a fresh page, 30 warmups, and 50 measurements. The script checks that the
counter changes and saves all samples, median, p95, browser, machine, and Git
revision to `benchmarks/results/flush-scaling.json`. The timing includes event
dispatch and the scheduled flush; it ends before paint, and timer resolution,
garbage collection, and page size can affect it. This synthetic workload
isolates unrelated row bindings, not separate component instances, and is not
a cross-framework comparison. Run more than once to assess variability.

The 2026-12-08 run on Apple M1 / Chromium 147 measured median action and flush
times of approximately 0, 0.1, 0.3, 1.65, and 2.7 ms at 0, 100, 1,000,
5,000, and 10,000 unrelated row bindings respectively. The 10,000-binding
95th percentile was 3.1 ms. These results omit rendering and use simple row
bindings; one run does not establish variability across machines or workloads.

## Memory and cleanup

Run `bun run bench:memory` to record the baseline and 12 cycles of creating
1,000 rows, updating every tenth, and clearing the table. After each clear the
script asks Chromium to collect garbage and records JavaScript heap usage and
DOM node, document, and event listener counts. Results are printed and saved to
`benchmarks/results/memory.json`, with browser and machine information.
Heap usage does not include all browser memory; forced collection and browser
caches make small differences normal. Look for a sustained trend over cycles,
and repeat the run before treating growth as evidence of a leak. These local
diagnostics do not compare frameworks.

The 2026-12-08 run on Apple M1 / Chromium 147 showed heap usage rising from
1,317,356 bytes before the first cycle to 2,187,956 after it, then remaining
between 2,232,536 and 2,272,936 bytes over cycles 2–12. DOM nodes and event
listeners stabilized at 139 and 32 after the first cycle. This single run does
not prove the absence of leaks or explain the initial increase.

## Site startup

Run `bun run bench:startup` to start the local site server and record a first
and repeat visit to the documentation page. Results are saved to
`benchmarks/results/site-startup.json` with navigation timings, observed time
until the current wrappers load, individual resource requests, browser, and
machine information. The development server sends `no-store`, so the repeat
visit is not a warm HTTP-cache measurement; both use unthrottled loopback.
Observed wrapper readiness includes automation overhead and does not guarantee
that later asynchronous work is complete. These measurements are not production
field metrics.

On 2026-12-08, a local Apple M1 / Chromium 147 run observed first contentful
paint at 220 ms on the first visit and 60 ms on the repeat; wrapper readiness
was observed at 589 ms and 207 ms respectively. Each visit loaded 20 views
among 35 resource requests, with no failed requests. This is a single,
unthrottled loopback run with no-store responses; readiness includes automation
polling, and the repeat is not a warm HTTP-cache measurement.
