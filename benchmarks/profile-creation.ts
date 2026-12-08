// Capture browser CPU profiles for data-wrapper row creation. Not an upstream benchmark.
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release } from 'node:os';

const adapter = new URL('./js-framework-benchmark/', import.meta.url);
const bundle = new URL('./results/profile-data-wrapper.js', import.meta.url);
const output = new URL('./results/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
    for (const [size, button] of [[1000, '#run'], [10000, '#runlots']] as const) {
        const page = await browser.newPage();
        await page.route('http://example.test/**', async route => {
            const path = new URL(route.request().url()).pathname;
            const body = path.endsWith('/view.html') ? await readFile(new URL('view.html', adapter))
                : path.endsWith('/dist/data-wrapper.js') ? await readFile(bundle)
                : path.endsWith('.css') ? '' : await readFile(new URL('index.html', adapter));
            await route.fulfill({ body, contentType: path.endsWith('.js') ? 'text/javascript' : path.endsWith('.map') ? 'application/json' : path.endsWith('.css') ? 'text/css' : 'text/html' });
        });
        await page.goto('http://example.test/frameworks/keyed/data-wrapper/');
        await page.locator(button).waitFor();
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
        await cdp.send('Profiler.start');
        await page.locator(button).click();
        await page.locator('tbody tr').nth(size - 1).waitFor({ state: 'attached' });
        const { profile } = await cdp.send('Profiler.stop');
        await cdp.detach();
        await writeFile(new URL(`creation-${size}.cpuprofile`, output), JSON.stringify(profile));
        const nodes = new Map(profile.nodes.map(node => [node.id, node]));
        const hits = new Map<number, number>();
        for (const id of profile.samples ?? []) hits.set(id, (hits.get(id) ?? 0) + 1);
        const totalSamples = (profile.samples ?? []).length;
        const topSelf = [...hits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([id, samples]) => {
            const frame = nodes.get(id)?.callFrame;
            return { function: frame?.functionName || '(anonymous)', url: frame?.url || '', line: (frame?.lineNumber ?? -1) + 1, samples, percent: totalSamples ? +(samples * 100 / totalSamples).toFixed(1) : 0 };
        });
        const report = { kind: 'sampled browser CPU profile; not an official benchmark', recordedAt: new Date().toISOString(), browser: browser.version(), system: { platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model }, size, samplingIntervalMicroseconds: 100, totalSamples, topSelf, profile: `creation-${size}.cpuprofile` };
        await writeFile(new URL(`creation-${size}.json`, output), JSON.stringify(report, null, 2) + '\n');
        console.log(JSON.stringify(report, null, 2));
        await page.close();
    }
} finally { await browser.close(); }
