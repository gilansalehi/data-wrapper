import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = new URL('../../site/', import.meta.url);

test('SVG clock, timer and stopwatch keep time across mode changes', async ({ page }) => {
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
    await expect(timer.getByLabel('Current time')).toBeVisible();
    await page.clock.pauseAt(new Date('2026-01-01T12:00:05Z'));
    await expect(timer.getByRole('button', { name: 'Time', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(timer.getByLabel('Current time')).toHaveText(await page.evaluate(() => new Date().toLocaleTimeString()));
    await expect(timer.getByLabel('Current time')).toHaveCSS('font-variant-numeric', 'tabular-nums');
    await page.clock.fastForward(2000);
    await expect(timer.getByLabel('Current time')).toHaveText(await page.evaluate(() => new Date().toLocaleTimeString()));
    await expect(timer.locator('.svg-timer__hands line')).toHaveCount(3);
    await timer.getByRole('button', { name: 'Timer', exact: true }).click();
    await expect(timer.getByLabel('Time remaining')).toHaveText('1:00');
    await expect(timer.locator('svg line')).toHaveCount(12);
    await timer.getByRole('button', { name: '15 sec' }).click();
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:15');
    const ring = timer.locator('.svg-timer__progress');
    const initialOffset = Number(await ring.getAttribute('stroke-dashoffset'));
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(5000);
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:10');
    expect(Number(await ring.getAttribute('stroke-dashoffset'))).toBeLessThan(initialOffset);
    await timer.getByRole('button', { name: 'Pause' }).click();
    await page.clock.fastForward(3000);
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:10');
    await timer.getByRole('button', { name: 'Start' }).click();
    await timer.getByRole('button', { name: 'Time', exact: true }).click();
    await page.clock.fastForward(10000);
    await timer.getByRole('button', { name: 'Timer', exact: true }).click();
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:00');
    await expect(timer.getByText('Time is up', { exact: true })).toBeVisible();
    await expect(timer.locator('svg .svg-timer__done')).toHaveText('TIME IS UP');
    await timer.getByRole('button', { name: 'Reset' }).click();
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:15');
    await expect(timer.locator('svg .svg-timer__done')).toHaveCount(0);
    const svg = timer.locator('svg');
    await svg.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const box = await svg.boundingBox();
    if (!box) throw new Error('Missing timer dial');
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const radius = box.width * 82 / 200;
    await page.mouse.move(cx, cy - radius);
    await page.mouse.down();
    await page.mouse.move(cx + radius, cy, { steps: 8 });
    await page.mouse.up();
    await expect(timer.getByLabel('Time remaining')).toHaveText('15:15');
    const slider = timer.getByRole('slider', { name: /Set duration/ });
    await expect(slider).toHaveAttribute('aria-valuetext', '15:15');
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:00');
    await expect(timer.getByRole('button', { name: 'Start' })).toBeDisabled();
    await page.keyboard.press('End');
    await expect(timer.getByLabel('Time remaining')).toHaveText('12:00:00');
    await timer.getByRole('button', { name: '1 min' }).click();
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(5000);
    const point = (degrees: number) => ({
        x: cx + radius * Math.sin(degrees * Math.PI / 180),
        y: cy - radius * Math.cos(degrees * Math.PI / 180),
    });
    const beforeTwelve = point(-10), afterTwelve = point(10);
    await page.mouse.move(beforeTwelve.x, beforeTwelve.y);
    await page.mouse.down();
    await page.mouse.move(afterTwelve.x, afterTwelve.y, { steps: 8 });
    await page.mouse.up();
    await expect(timer.getByLabel('Time remaining')).toHaveText('4:15');
    await expect(timer.getByText('Paused', { exact: true })).toBeVisible();
    await timer.getByRole('button', { name: '15 sec' }).click();
    await timer.getByRole('button', { name: 'Stopwatch' }).click();
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:00.0');
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(12300);
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:12.3');
    await timer.getByRole('button', { name: 'Time', exact: true }).click();
    await page.clock.fastForward(2000);
    await timer.getByRole('button', { name: 'Stopwatch' }).click();
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:14.3');
    await timer.getByRole('button', { name: 'Pause' }).click();
    await page.clock.fastForward(3000);
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:14.3');
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(700);
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:15.0');
    await timer.getByRole('button', { name: 'Reset' }).click();
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:00.0');
    await page.locator('#svg-source summary').click();
    await expect(page.locator('#svg-source pre code')).toContainText('deadline');
});
