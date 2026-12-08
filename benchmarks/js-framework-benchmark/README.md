# Keyed js-framework-benchmark adapter

This adapter uses ordinary data-wrapper `*for`, `$`, and `@` bindings for the [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) table. It passed the upstream keyed identity check and nine CPU workload smoke tests. It has not been submitted to the upstream published results.

From the data-wrapper repository root:

```sh
bun run bench:quick  # three samples per operation
bun run bench        # upstream default of fifteen samples
```

Each command prepares an ignored `.benchmarks/js-framework-benchmark/` checkout on first use, installs the upstream server, driver, and React Hooks adapter dependencies, builds the data-wrapper and React benchmark apps, starts the server, measures data-wrapper, React Hooks, and VanillaJS in the same Chrome session, then updates `site/data/benchmarks.json`. The comparison page reads that checked-in snapshot. Subsequent runs reuse the checkout and dependencies. `bun run bench:setup` prepares everything without measuring.

React and its build tools are dependencies of the upstream `react-hooks` benchmark adapter. The benchmark checkout and its dependencies are development-only and excluded from this repository and the published library bundle. Running `bun i` at the data-wrapper root installs this repository's dependencies; `bun run bench` prepares the separate upstream ones when needed.

Raw upstream results remain in `.benchmarks/js-framework-benchmark/webdriver-ts/results/`. The site JSON retains the median and individual samples for all nine CPU operations. The importer rejects partial or mismatched runs. Set `BENCHMARK_CHECKOUT` to an existing upstream checkout if you want to reuse it, and `BENCH_BROWSER` to override the automatically read Chrome version. Compare results only when frameworks were measured on the same machine, browser, and runner settings.
