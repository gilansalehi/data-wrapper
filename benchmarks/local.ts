// A repeatable local trend check using the standard benchmark adapter.
// These numbers are not js-framework-benchmark results or cross-framework ranks.
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const adapter = new URL('./js-framework-benchmark/', import.meta.url);
const bundle = new URL('../dist/data-wrapper.js', import.meta.url);
const iterations = Number.parseInt(process.argv[2] ?? '3', 10);
if (!Number.isInteger(iterations) || iterations < 1) throw new Error('Expected a positive iteration count');

const browser = await chromium.launch();
const samples: Record<string, number[]> = Object.create(null);

try {
    for (let i = 0; i < iterations; i++) {
        const page = await browser.newPage();
        await page.route('http://example.test/**', async route => {
            const path = new URL(route.request().url()).pathname;
            if (path === '/css/currentStyle.css') {
                await route.fulfill({ body: '.glyphicon { display: inline-block; width: 1em; height: 1em; }', contentType: 'text/css' });
                return;
            }
            const file = path.endsWith('/view.html') ? new URL('view.html', adapter)
                : path.endsWith('/dist/data-wrapper.js') ? bundle
                : new URL('index.html', adapter);
            await route.fulfill({
                body: await readFile(file),
                contentType: path.endsWith('.js') ? 'text/javascript' : 'text/html',
            });
        });
        await page.goto('http://example.test/frameworks/keyed/data-wrapper/');
        await page.locator('#run').waitFor();

        const measure = async (name: string, selector: string) => {
            const ms = await page.evaluate(async selector => {
                const target = document.querySelector<HTMLElement>(selector);
                if (!target) throw new Error(`Missing ${selector}`);
                const start = performance.now();
                target.click();
                await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
                return performance.now() - start;
            }, selector);
            (samples[name] ??= []).push(ms);
        };

        await measure('create1k', '#run');
        await measure('update10th', '#update');
        await measure('select', 'tbody tr:nth-of-type(2) td:nth-child(2) a');
        await measure('swap', '#swaprows');
        await measure('remove', 'tbody tr:nth-of-type(2) td:nth-child(3) span');
        await measure('clear', '#clear');
        await measure('create10k', '#runlots');
        await page.close();
    }
} finally {
    await browser.close();
}

const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
};

console.log(JSON.stringify({
    kind: 'local trend check; not official js-framework-benchmark',
    chromium: browser.version(),
    iterations,
    results: Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, {
        medianMs: Number(median(values).toFixed(2)),
        samplesMs: values.map(value => Number(value.toFixed(2))),
    }])),
}, null, 2));
