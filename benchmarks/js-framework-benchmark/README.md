# Keyed js-framework-benchmark adapter

This is a local adapter for [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark). It uses `data-wrapper` bindings for every row and action. It has not been submitted to the upstream results table.

Build from this repository:

```sh
cd benchmarks/js-framework-benchmark
bun run build-prod
```

To run the official harness, check out the benchmark separately and link this directory as `frameworks/keyed/data-wrapper`. Install the benchmark's server and driver as its README directs, then run its `rebuild-ci`, `isKeyed`, and benchmark commands for `keyed/data-wrapper`. The symlink keeps the adapter's `../../src/lib/index.ts` build path anchored to this repository. Record the benchmark commit, browser version, hardware, command, and raw result files with any published numbers. Compare only frameworks measured in the same run and environment.

The adapter's `view.html` intentionally uses ordinary `*for`, `$`, and `@` bindings. The persistent `<template>` in `<tbody>` is required by the library's list directive. A local Playwright contract test at `tests/browser/benchmark.pw.ts` verifies the standard row operations before timing.

## Compare with React on the same machine

The upstream `keyed/react-hooks` adapter is React 19.2.0 in the checkout used for the initial data-wrapper measurements (`c821254`). It needs its own dependencies and production build before the driver can run it. Replace `BENCHMARK_CHECKOUT` with your upstream checkout path:

```sh
cd "$BENCHMARK_CHECKOUT/frameworks/keyed/react-hooks"
bun install --ignore-scripts
bun run build-prod
```

With the upstream server running on port 8767, run the same workloads and iteration count used for data-wrapper and VanillaJS:

```sh
cd "$BENCHMARK_CHECKOUT/webdriver-ts"
PORT=8767 bun dist/benchmarkRunner.js \
  --framework keyed/data-wrapper-bench keyed/react-hooks keyed/vanillajs \
  --benchmark 01_run1k 03_update10th1k_x16 04_select1k 05_swap1k 07_create10k \
  --runner playwright --headless --count 3
```

The result JSON files land in `webdriver-ts/results/`. Three iterations are a quick comparison; use the upstream default of 15 for numbers intended for the public site. The upstream server and driver dependencies were installed in the temporary checkout during the first local run, and `data-wrapper-bench` is a copy of this adapter with its built bundle.
