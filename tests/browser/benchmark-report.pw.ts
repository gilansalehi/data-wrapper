import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('comparison benchmark table reads the checked-in result JSON', async ({ page }) => {
    const report = JSON.parse(await readFile(new URL('../../site/data/benchmarks.json', import.meta.url), 'utf8'));
    const files = {
        '/dist/data-wrapper.js': new URL('../../dist/data-wrapper.js', import.meta.url),
        '/views/compare/benchmarks.html': new URL('../../site/views/compare/benchmarks.html', import.meta.url),
        '/data/benchmarks.json': new URL('../../site/data/benchmarks.json', import.meta.url),
    } as const;
    await page.route('http://example.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/') {
            await route.fulfill({
                body: `<!doctype html><script type="importmap">{"imports":{"data-wrapper":"/dist/data-wrapper.js"}}</script>
                    <script type="module" src="/dist/data-wrapper.js"></script>
                    <data-wrapper src="/views/compare/benchmarks.html"></data-wrapper>`,
                contentType: 'text/html',
            });
            return;
        }
        const file = files[path as keyof typeof files];
        if (!file) throw new Error(`Unexpected request: ${path}`);
        await route.fulfill({
            body: await readFile(file),
            contentType: path.endsWith('.js') ? 'text/javascript'
                : path.endsWith('.json') ? 'application/json' : 'text/html',
        });
    });
    await page.goto('/');
    const shown = (value: { medianMs: number } | null) => value == null ? 'Pending run'
        : new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value.medianMs);
    const rows = page.locator('#benchmarks tbody tr');
    await expect(rows).toHaveCount(report.rows.length);
    for (const [i, row] of report.rows.entries()) {
        await expect(rows.nth(i).locator('th')).toHaveText(row.label);
        const cells = rows.nth(i).locator('td');
        await expect(cells.nth(0)).toHaveText(shown(row.values.dataWrapper));
        await expect(cells.nth(1)).toHaveText(shown(row.values.react));
        await expect(cells.nth(2)).toHaveText(shown(row.values.vanilla));
    }
    await expect(page.locator('.bench-provenance')).toContainText(report.harnessCommit);
});
