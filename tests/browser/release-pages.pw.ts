import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = new URL('../../site/', import.meta.url);

test('version and changelog pages describe the unreleased build', async ({ page }) => {
    await page.addInitScript(() => {
        (window as unknown as Window & { importShim: (name: string) => Promise<unknown> }).importShim = name => {
            const maps = [...document.querySelectorAll<HTMLScriptElement>('script[type="importmap"]')];
            return import(maps.map(map => JSON.parse(map.textContent || '{}').imports?.[name]).find(Boolean));
        };
    });
    await page.route('http://example.test/**', async route => {
        let pathname = new URL(route.request().url()).pathname;
        if (pathname === '/versions' || pathname === '/changelog') pathname += '.html';
        try {
            const body = await readFile(new URL(`.${pathname}`, root));
            const ext = path.extname(pathname);
            await route.fulfill({ body, contentType: ext === '.html' ? 'text/html' : ext === '.js' ? 'text/javascript' : ext === '.css' ? 'text/css' : 'application/octet-stream' });
        } catch { await route.fulfill({ status: 404, body: 'Not found' }); }
    });
    await page.goto('/versions');
    await expect(page.getByText('0.1.1', { exact: true })).toBeVisible();
    await expect(page.getByText(/pinned files are not yet published/)).toBeVisible();
    await page.getByRole('link', { name: 'changelog', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: '0.1.1 — in preparation' })).toBeVisible();
});
