// Measure local documentation startup using the actual development server.
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release } from 'node:os';

const server = Bun.spawn(['bun', 'serve.ts'], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', SERVE_ROOT: 'site' }, stdout: 'pipe', stderr: 'inherit' });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
    const reader = server.stdout.getReader();
    const first = await reader.read();
    const address = new TextDecoder().decode(first.value).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (!address) throw new Error('Local site server did not report its address');
    browser = await chromium.launch();
    const context = await browser.newContext();
    const page = await context.newPage();
    const visits = [];
    for (const visit of ['first', 'repeat'] as const) {
        const failures: string[] = [];
        const onFailed = (request: import('@playwright/test').Request) => failures.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`);
        page.on('requestfailed', onFailed);
        const response = await page.goto(`${address}/framework.html`, { waitUntil: 'load' });
        if (!response?.ok()) throw new Error(`Site returned ${response?.status() ?? 'no response'}`);
        await page.waitForFunction(() => {
            const wrappers = [...document.querySelectorAll<HTMLElement>('data-wrapper[src]')];
            return wrappers.length > 0 && wrappers.every(el => (el as HTMLElement & { _loadedSrc?: string })._loadedSrc === el.getAttribute('src'));
        }, undefined, { timeout: 30000 });
        const metrics = await page.evaluate(() => {
            const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
            const fcp = performance.getEntriesByName('first-contentful-paint')[0];
            const requests = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
            return { observedReadyMs: performance.now(), domContentLoadedMs: nav.domContentLoadedEventEnd, loadMs: nav.loadEventEnd, firstContentfulPaintMs: fcp?.startTime ?? null, wrapperCount: document.querySelectorAll('data-wrapper[src]').length, requests: requests.map(r => ({ name: r.name, initiator: r.initiatorType, startMs: r.startTime, durationMs: r.duration, transferBytes: r.transferSize })) };
        });
        page.off('requestfailed', onFailed);
        visits.push({ visit, ...metrics, failures });
    }
    const report = { kind: 'local site startup observation; development server uses no-store', recordedAt: new Date().toISOString(), browser: browser.version(), system: { platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model }, path: '/framework.html', network: 'local loopback, unthrottled; dev server no-store', visits };
    await mkdir('benchmarks/results', { recursive: true });
    await writeFile('benchmarks/results/site-startup.json', JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
    await context.close();
} finally { if (browser) await browser.close(); server.kill(); await server.exited; }
