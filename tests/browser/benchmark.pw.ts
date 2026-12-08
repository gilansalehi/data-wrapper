import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const adapter = new URL('../../benchmarks/js-framework-benchmark/', import.meta.url);
const bundle = new URL('../../dist/data-wrapper.js', import.meta.url);

test('keyed benchmark adapter performs the standard row operations', async ({ page }) => {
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
    await page.goto('/frameworks/keyed/data-wrapper/');

    const rows = page.locator('tbody tr');
    await page.locator('#run').click();
    await expect(rows).toHaveCount(1000);
    await expect(rows.first().locator('td').first()).toHaveText('1');

    await page.locator('#update').click();
    await expect(rows.first().locator('td:nth-child(2) a')).toContainText(' !!!');

    const secondRow = await rows.nth(1).elementHandle();
    await page.locator('#swaprows').click();
    await expect(rows.nth(1).locator('td').first()).toHaveText('999');
    expect(await rows.nth(998).evaluate((row, previous) => row === previous, secondRow)).toBe(true);

    await rows.nth(1).locator('td:nth-child(2) a').click();
    await expect(rows.nth(1)).toHaveClass(/danger/);
    await expect(page.locator('tbody tr.danger')).toHaveCount(1);

    const mutations = await page.evaluate(async () => {
        const tbody = document.querySelector('tbody')!;
        const records: MutationRecord[] = [];
        const observer = new MutationObserver(batch => records.push(...batch));
        observer.observe(tbody, { childList: true });
        try {
            tbody.querySelector<HTMLElement>('tr:nth-of-type(2) td:nth-child(3) span')!.click();
            await Promise.resolve();
            records.push(...observer.takeRecords());
            return {
                added: records.reduce((n, record) => n + record.addedNodes.length, 0),
                removed: records.reduce((n, record) => n + record.removedNodes.length, 0),
            };
        } finally { observer.disconnect(); }
    });
    await expect(rows).toHaveCount(999);
    expect(mutations).toEqual({ added: 0, removed: 1 });

    await page.locator('#add').click();
    await expect(rows).toHaveCount(1999);
    await page.locator('#clear').click();
    await expect(rows).toHaveCount(0);
});
