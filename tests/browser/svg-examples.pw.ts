import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = new URL('../../site/', import.meta.url);
test('gallery presents HTML first and supports interactive SVG charts', async ({ page }) => {
    const unresolved: string[] = [];
    page.on('console', message => {
        if (message.type() === 'warning' && message.text().includes('unresolved binding')) unresolved.push(message.text());
    });
    await page.addInitScript(() => {
        (window as unknown as Window & { importShim: (name: string) => Promise<unknown> }).importShim = name => {
            const maps = [...document.querySelectorAll<HTMLScriptElement>('script[type="importmap"]')];
            return import(maps.map(map => JSON.parse(map.textContent || '{}').imports?.[name]).find(Boolean));
        };
    });
    await page.route('http://example.test/**', async route => {
        let pathname = new URL(route.request().url()).pathname;
        if (pathname === '/examples') pathname = '/examples.html';
        try {
            const body = await readFile(new URL(`.${pathname}`, root));
            const ext = path.extname(pathname);
            await route.fulfill({ body, contentType: ext === '.html' ? 'text/html' : ext === '.js' ? 'text/javascript' : ext === '.css' ? 'text/css' : 'application/octet-stream' });
        } catch { await route.fulfill({ status: 404, body: 'Not found' }); }
    });
    await page.goto('/examples');
    const groups = page.locator('.examples-group');
    await expect(groups).toHaveCount(2);
    await expect(groups.first().locator(':scope > h3')).toHaveText('HTML examples');
    await expect(groups.last().locator(':scope > h3')).toHaveText('SVG examples');
    await expect(page.locator('#svg-examples .example-card')).toHaveCount(3);
    expect(unresolved).toEqual([]);
    for (const width of [1440, 480]) {
        await page.setViewportSize({ width, height: 900 });
        for (const group of await groups.all()) {
            const cards = group.locator('.example-card');
            const first = await cards.nth(0).boundingBox();
            const second = await cards.nth(1).boundingBox();
            if (!first || !second) throw new Error('Missing example cards');
            expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
            expect(second.x).toBeCloseTo(first.x, 0);
        }
    }
    const timerCard = page.locator('#svg-examples .example-card').first();
    await timerCard.locator('summary').click();
    await expect(timerCard.locator('pre code')).toContainText('deadline');
    for (const width of [1440, 480]) {
        await page.setViewportSize({ width, height: 900 });
        const dimensions = await timerCard.locator('pre').evaluate(pre => {
            pre.scrollLeft = pre.scrollWidth;
            return {
                panelWidth: pre.getBoundingClientRect().width,
                cardWidth: pre.closest('.example-card')!.getBoundingClientRect().width,
                clientWidth: pre.clientWidth,
                scrollWidth: pre.scrollWidth,
                clientHeight: pre.clientHeight,
                scrollHeight: pre.scrollHeight,
                scrollLeft: pre.scrollLeft,
            };
        });
        expect(dimensions.panelWidth).toBeLessThanOrEqual(dimensions.cardWidth);
        expect(dimensions.scrollWidth).toBeGreaterThan(dimensions.clientWidth);
        expect(dimensions.scrollLeft).toBeGreaterThan(0);
        expect(dimensions.scrollHeight).toBe(dimensions.clientHeight);
    }
    const chart = page.locator('#svg-examples .svg-chart');
    const bar = chart.getByRole('button', { name: 'Build, 80 points' });
    await expect(bar).toBeVisible();
    await bar.focus();
    await page.keyboard.press('Enter');
    await expect(chart.locator('output')).toHaveText('Build: 80 points');
    await chart.getByRole('button', { name: 'Decrease selected value' }).click();
    await expect(chart.locator('output')).toHaveText('Build: 70 points');
    await expect(chart.getByRole('button', { name: 'Build, 70 points' })).toHaveAttribute('aria-pressed', 'true');
    await chart.getByRole('button', { name: 'Ship, 65 points' }).click();
    await expect(chart.locator('output')).toHaveText('Ship: 65 points');
    const wave = page.locator('#svg-examples .svg-wave');
    const originalPath = await wave.locator('path').getAttribute('d');
    await wave.locator('input').evaluate((input: HTMLInputElement) => { input.value = '10'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await expect(wave.locator('output')).toHaveText('10');
    await expect(wave.locator('path')).not.toHaveAttribute('d', originalPath!);
    await wave.getByRole('button', { name: 'Grid' }).click();
    await expect(wave.locator('.svg-wave__grid')).toHaveCount(0);
});
