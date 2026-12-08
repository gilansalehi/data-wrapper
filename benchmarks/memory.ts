// Trend retained JS heap and DOM node counts after repeated table lifecycles.
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release } from 'node:os';

const adapter = new URL('./js-framework-benchmark/', import.meta.url);
const bundle = new URL('../dist/data-wrapper.js', import.meta.url);
const browser = await chromium.launch();
try {
    const page = await browser.newPage();
    await page.route('http://example.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        const body = path.endsWith('/view.html') ? await readFile(new URL('view.html', adapter))
            : path.endsWith('/dist/data-wrapper.js') ? await readFile(bundle)
            : path.endsWith('.css') ? '' : await readFile(new URL('index.html', adapter));
        await route.fulfill({ body, contentType: path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html' });
    });
    await page.goto('http://example.test/frameworks/keyed/data-wrapper/');
    await page.locator('#run').waitFor();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('HeapProfiler.enable');
    const samples = [];
    for (let cycle = 0; cycle <= 12; cycle++) {
        if (cycle) {
            await page.locator('#run').click();
            await page.locator('tbody tr').nth(999).waitFor({ state: 'attached' });
            await page.locator('#update').click();
            await page.locator('#clear').click();
            await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 0);
        }
        await cdp.send('HeapProfiler.collectGarbage');
        const heap = await cdp.send('Runtime.getHeapUsage');
        const dom = await cdp.send('Memory.getDOMCounters');
        samples.push({ cycle, usedHeapBytes: heap.usedSize, domNodes: dom.nodes, documents: dom.documents, eventListeners: dom.jsEventListeners });
    }
    const report = { kind: 'local retained memory trend after forced garbage collection; not an official benchmark', recordedAt: new Date().toISOString(), browser: browser.version(), system: { platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model }, workload: 'create 1000 rows, update every tenth, clear; 12 cycles', samples };
    await mkdir('benchmarks/results', { recursive: true });
    await writeFile('benchmarks/results/memory.json', JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
    await cdp.detach();
} finally { await browser.close(); }
