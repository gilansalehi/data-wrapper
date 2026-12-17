import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = new URL('../../site/', import.meta.url);

test('SVG guide timer starts, pauses, finishes and resets', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-01T12:00:00Z') });
    await page.addInitScript(() => {
        (window as unknown as Window & { importShim: (name: string) => Promise<unknown> }).importShim = name => {
            const maps = [...document.querySelectorAll<HTMLScriptElement>('script[type="importmap"]')];
            const url = maps.map(map => JSON.parse(map.textContent || '{}').imports?.[name]).find(Boolean);
            return import(url);
        };
    });
    await page.route('http://example.test/**', async route => {
        let pathname = new URL(route.request().url()).pathname;
        if (pathname === '/svg') pathname = '/svg.html';
        const file = new URL(`.${pathname}`, root);
        try {
            const body = await readFile(file);
            const ext = path.extname(pathname);
            const contentType = ext === '.html' ? 'text/html' : ext === '.js' ? 'text/javascript'
                : ext === '.css' ? 'text/css' : ext === '.json' ? 'application/json' : 'application/octet-stream';
            await route.fulfill({ body, contentType });
        } catch { await route.fulfill({ status: 404, body: 'Not found' }); }
    });
    await page.goto('/svg');
    const timer = page.locator('.svg-timer');
    await expect(timer.getByLabel('Time remaining')).toHaveText('1:00');
    await expect(timer.locator('svg line')).toHaveCount(12);
    await timer.getByRole('button', { name: '15 sec' }).click();
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:15');
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(5000);
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:10');
    await timer.getByRole('button', { name: 'Pause' }).click();
    await page.clock.fastForward(3000);
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:10');
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(10000);
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:00');
    await expect(timer.getByText('Time is up', { exact: true })).toBeVisible();
    await expect(timer.locator('svg .svg-timer__done')).toHaveText('TIME IS UP');
    await timer.getByRole('button', { name: 'Reset' }).click();
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:15');
    await expect(timer.locator('svg .svg-timer__done')).toHaveCount(0);
    await page.locator('#svg-source summary').click();
    await expect(page.locator('#svg-source pre code')).toContainText('deadline');
});
