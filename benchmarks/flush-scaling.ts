// Measure one action as unrelated row binding count grows. Not an upstream benchmark.
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release } from 'node:os';
import { execFileSync } from 'node:child_process';

const bundle = new URL('../dist/data-wrapper.js', import.meta.url);
const sizes = [0, 100, 1000, 5000, 10000];
const warmup = 30;
const iterations = 50;
const view = `<script type="module" data-module="@benchmark/flush-scaling">
    export let count = 0;
    export const increment = () => { count++; };
    export const rows = Array.from({length: Number(new URL(location.href).searchParams.get('size'))}, (_, id) => ({id, value: 'unchanged'}));
</script>
<button id="action" @click="increment">Increment</button>
<span id="result" $text="count"></span>
<div id="unrelated"><template *for="item of rows"><span $text="item/value"></span></template></div>`;
const browser = await chromium.launch();
const results = [];
try {
    for (const size of sizes) {
        const page = await browser.newPage();
        await page.route('http://example.test/**', async route => {
            const path = new URL(route.request().url()).pathname;
            const body = path === '/dist/data-wrapper.js' ? await readFile(bundle)
                : path === '/view.html' ? view
                : '<!doctype html><script type="module" src="/dist/data-wrapper.js"></script><data-wrapper src="/view.html"></data-wrapper>';
            await route.fulfill({ body, contentType: path.endsWith('.js') ? 'text/javascript' : 'text/html' });
        });
        await page.goto(`http://example.test/?size=${size}`);
        await page.locator('#action').waitFor();
        const samples = await page.evaluate(async ({ warmup, iterations, size }) => {
            const button = document.querySelector<HTMLButtonElement>('#action')!;
            const output = document.querySelector('#result')!;
            const count = document.querySelectorAll('#unrelated > span').length;
            if (count !== size) throw new Error(`Expected ${size} unrelated rows, got ${count}`);
            const times: number[] = [];
            for (let i = 0; i < warmup + iterations; i++) {
                const start = performance.now();
                button.click();
                await Promise.resolve(); // action's scheduled flush runs before this continuation
                const elapsed = performance.now() - start;
                if (output.textContent !== String(i + 1)) throw new Error('Action did not update output');
                if (i >= warmup) times.push(elapsed);
            }
            return times;
        }, { warmup, iterations, size });
        const sorted = [...samples].sort((a, b) => a - b);
        results.push({ unrelatedBindings: size, medianMs: (sorted[24] + sorted[25]) / 2, p95Ms: sorted[Math.ceil(sorted.length * .95) - 1], samplesMs: samples });
        await page.close();
    }
} finally { await browser.close(); }
let revision = 'unrecorded';
try { revision = execFileSync('git', ['rev-parse', '--short', 'HEAD']).toString().trim(); } catch {}
const report = { kind: 'local action and flush scaling; no paint; not an official benchmark', recordedAt: new Date().toISOString(), browser: browser.version(), system: { platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model }, revision, warmup, iterations, results };
await mkdir('benchmarks/results', { recursive: true });
await writeFile('benchmarks/results/flush-scaling.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
