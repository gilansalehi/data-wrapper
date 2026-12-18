import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = new URL('../../site/', import.meta.url);

test.use({ timezoneId: 'America/New_York' });

test('SVG clock, flag timer and stopwatch share controls and displays', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-01T12:00:00Z') });
    await page.addInitScript(() => {
        const sound = window as unknown as { soundStarts: number };
        sound.soundStarts = 0;
        class FakeAudioContext {
            state = 'running'; currentTime = 0; destination = {};
            createOscillator() { return { type: '', frequency: { value: 0 }, connect() {}, start() { sound.soundStarts++; }, stop() {} }; }
            createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
            close() { return Promise.resolve(); }
        }
        Object.defineProperty(window, 'AudioContext', { value: FakeAudioContext });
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
    await expect(timer.locator('.svg-timer__face-label')).toHaveCount(0);
    const faceBox = await timer.locator('.svg-timer__face').boundingBox();
    const dialBox = await timer.locator('.svg-timer__dial').boundingBox();
    if (!faceBox || !dialBox) throw new Error('Missing timer geometry');
    const handle = timer.locator('.svg-timer__handle');
    await page.mouse.move(0, 0);
    await expect(handle).toHaveCSS('filter', 'none');
    await page.mouse.move(faceBox.x + faceBox.width / 2, faceBox.y + faceBox.height / 2);
    await expect(handle).not.toHaveCSS('filter', 'none');
    for (const [name, degrees] of [['Start', 45], ['Show digital display', 225], ['Settings', 135]] as const) {
        const box = await timer.getByRole('button', { name }).boundingBox();
        if (!box) throw new Error(`Missing ${name} button`);
        const x = box.x + box.width / 2 - (faceBox.x + faceBox.width / 2);
        const y = box.y + box.height / 2 - (faceBox.y + faceBox.height / 2);
        expect(Math.hypot(x, y)).toBeCloseTo(faceBox.width * .47 + 22, 0);
        expect((Math.atan2(x, -y) * 180 / Math.PI + 360) % 360).toBeCloseTo(degrees, 0);
    }
    await expect(timer.getByRole('button', { name: 'Reset' })).toHaveCount(0);
    await page.clock.pauseAt(new Date('2026-01-01T12:00:05Z'));
    await expect(timer.getByLabel('Current time')).toHaveText(await page.evaluate(() => new Date().toLocaleTimeString()));
    await expect(timer.getByLabel('Current time').locator('..')).toHaveClass('sr-only');
    await expect(timer.locator('.svg-timer__hands line')).toHaveCount(3);
    await expect(timer.getByRole('button', { name: 'Show digital display' }).locator('circle')).toHaveCount(1);
    await timer.getByRole('button', { name: 'Show digital display' }).click();
    await expect(timer.locator('.svg-timer__face-label')).toHaveText('New York');
    const clockParts = await page.evaluate(() => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' }).formatToParts(new Date()));
    const period = clockParts.find(part => part.type === 'dayPeriod')?.value;
    if (period) {
        await expect(timer.locator('svg .svg-timer__time')).toHaveText(clockParts.filter(part => part.type !== 'dayPeriod').map(part => part.value).join('').trim());
        await expect(timer.locator('svg .svg-timer__period')).toHaveText(period);
        await expect(timer.locator('svg .svg-timer__period')).toHaveAttribute('y', '122');
    } else {
        await expect(timer.locator('svg .svg-timer__time')).toHaveText(await page.evaluate(() => new Date().toLocaleTimeString()));
    }
    await expect(timer.locator('svg .svg-timer__time')).toHaveAttribute('y', '100');
    await expect(timer.getByRole('button', { name: 'Show analog display' }).locator('text')).toHaveText('12');
    await timer.getByRole('button', { name: 'Show analog display' }).click();
    await expect(timer.locator('.svg-timer__face-label')).toHaveCount(0);
    await expect(timer.locator('.svg-timer__hands line')).toHaveCount(3);

    const startButton = timer.getByRole('button', { name: 'Start' });
    const originalButton = await startButton.elementHandle();
    await startButton.focus();
    await page.keyboard.press('Space');
    expect(await timer.getByRole('button', { name: 'Pause' }).evaluate((node, original) => node === original, originalButton)).toBe(true);
    const resetBox = await timer.getByRole('button', { name: 'Reset' }).boundingBox();
    if (!resetBox) throw new Error('Missing Reset button');
    const resetX = resetBox.x + resetBox.width / 2 - (faceBox.x + faceBox.width / 2);
    const resetY = resetBox.y + resetBox.height / 2 - (faceBox.y + faceBox.height / 2);
    expect(Math.hypot(resetX, resetY)).toBeCloseTo(faceBox.width * .47 + 22, 0);
    expect((Math.atan2(resetX, -resetY) * 180 / Math.PI + 360) % 360).toBeCloseTo(75, 0);
    await expect(timer.locator('.svg-timer__bezel')).toHaveCount(0);
    await expect(timer.getByRole('button', { name: 'Set timer' })).toHaveCount(0);
    const faceX = faceBox.x + faceBox.width / 2, faceY = faceBox.y + faceBox.height / 2, faceRadius = faceBox.width * 82 / 200;
    await page.mouse.move(faceX, faceY - faceRadius);
    await page.mouse.down();
    await page.mouse.move(faceX - faceRadius, faceY, { steps: 8 });
    await page.mouse.up();
    await page.clock.fastForward(12300);
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:12.3');
    await expect(timer.locator('.svg-timer__timing-hands line')).toHaveCount(3);
    await expect(timer.locator('.svg-timer__progress')).toHaveAttribute('data-countdown', 'false');
    expect(Number((await timer.locator('.svg-timer__timing-second').getAttribute('transform'))!.match(/rotate\(([^ ]+)/)![1])).toBeCloseTo(73.8);
    await expect(timer.locator('.svg-timer__wedge')).toHaveAttribute('d', /A 82 82/);
    const wedgeEndpoint = async () => {
        const path = await timer.locator('.svg-timer__wedge').getAttribute('d');
        const coordinates = path!.match(/ A 82 82 0 [01] [01] ([\d.-]+) ([\d.-]+) Z$/);
        if (!coordinates) throw new Error(`Unexpected wedge: ${path}`);
        return { x: Number(coordinates[1]), y: Number(coordinates[2]) };
    };
    expect((await wedgeEndpoint()).x).toBeCloseTo(100 + 82 * Math.sin(12.3 / 60 * 2 * Math.PI));
    await timer.getByRole('button', { name: 'Show digital display' }).click();
    await expect(timer.locator('.svg-timer__face-label')).toHaveText('Stopwatch');
    await expect(timer.locator('.svg-timer__wedge')).toHaveCount(0);
    await expect(timer.locator('.svg-timer__timing-hands')).toHaveCount(0);
    await expect(timer.locator('.svg-timer__face .svg-timer__time')).toHaveText('0:12.3');
    await timer.getByRole('button', { name: 'Show analog display' }).click();
    await expect(timer.locator('.svg-timer__wedge')).toHaveCount(1);
    await timer.getByRole('button', { name: 'Pause' }).click();
    await expect(timer.locator('.svg-timer__handle')).toHaveCount(1);
    await expect(timer.getByRole('button', { name: 'Reset' })).toBeVisible();
    await page.clock.fastForward(3000);
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:12.3');
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(700);
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:13.0');
    await page.clock.fastForward(47000);
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('1:00.0');
    expect((await wedgeEndpoint()).x).toBeCloseTo(100 + 82 * Math.sin(2 * Math.PI / 60));
    await page.clock.fastForward(3540000);
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('1:00:00.0');
    expect((await wedgeEndpoint()).x).toBeCloseTo(141);
    await timer.getByRole('button', { name: 'Reset' }).click();
    await expect(timer.getByLabel('Current time')).toBeVisible();
    await expect(timer.getByRole('button', { name: 'Reset' })).toHaveCount(0);
    await expect(timer.locator('.svg-timer__hands line')).toHaveCount(3);

    await timer.getByRole('button', { name: 'Settings' }).click();
    await expect(timer.getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-expanded', 'true');
    await timer.getByLabel('Face style').selectOption('midnight');
    await expect(timer).toHaveAttribute('data-skin', 'midnight');
    await timer.getByLabel('Face style').selectOption('ivory');
    await expect(timer).toHaveAttribute('data-skin', 'ivory');
    await timer.getByLabel('Clock format').selectOption('24');
    await timer.getByRole('button', { name: 'Show digital display' }).click();
    await expect(timer.locator('.svg-timer__period')).toHaveCount(0);
    await timer.getByLabel('Clock format').selectOption('12');
    await expect(timer.locator('.svg-timer__period')).toBeVisible();
    await timer.getByRole('button', { name: 'Show analog display' }).click();
    const controlHeights = await timer.locator('.svg-timer__settings-panel .form-control').evaluateAll(controls => controls.map(control => control.getBoundingClientRect().height));
    expect(Math.max(...controlHeights) - Math.min(...controlHeights)).toBeLessThan(1);
    await timer.getByLabel('Timer sound').selectOption('pulse');
    await timer.getByRole('button', { name: 'Preview sound' }).click();
    expect(await page.evaluate(() => (window as unknown as { soundStarts: number }).soundStarts)).toBe(3);
    await timer.getByLabel('Timer sound').selectOption('chime');
    await timer.getByRole('button', { name: 'Preview sound' }).click();
    expect(await page.evaluate(() => (window as unknown as { soundStarts: number }).soundStarts)).toBe(5);
    await timer.getByRole('button', { name: 'Settings' }).click();
    await timer.getByRole('button', { name: 'Settings' }).click();
    await expect(timer.getByLabel('Timer sound')).toHaveValue('chime');
    await timer.getByRole('button', { name: 'Settings' }).click();

    const slider = timer.getByRole('slider', { name: 'Timer duration' });
    await slider.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowUp');
    await expect(slider).toHaveCSS('outline-style', 'none');
    await expect(slider.locator('.svg-timer__handle')).toHaveCSS('stroke-width', '3px');
    await expect(slider.locator('title')).toHaveText('Set timer');
    await expect(slider).toHaveAttribute('aria-valuetext', '1:00');
    await expect(timer.locator('.svg-timer__face .svg-timer__time')).toHaveText('1:00');
    await expect(timer.locator('.svg-timer__handle')).toHaveCount(1);
    await timer.getByRole('button', { name: 'Start' }).click();
    const timerWedge = timer.locator('.svg-timer__wedge');
    const ring = timer.locator('.svg-timer__progress');
    await expect(timer.locator('.svg-timer__face-label')).toHaveCount(0);
    await timer.getByRole('button', { name: 'Show digital display' }).click();
    await expect(timer.locator('.svg-timer__face-label')).toHaveText('Timer');
    await timer.getByRole('button', { name: 'Show analog display' }).click();
    await expect(ring).toHaveAttribute('data-countdown', 'true');
    const initialOffset = Number(await ring.getAttribute('stroke-dashoffset'));
    await expect(timer.locator('.svg-timer__handle')).toHaveAttribute('cx', '100');
    await expect(timer.locator('.svg-timer__handle')).toHaveAttribute('cy', '18');
    const initialWedge = await timerWedge.getAttribute('d');
    await page.clock.fastForward(20000);
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:40');
    await expect(timer.locator('.svg-timer__timing-second')).toHaveAttribute('transform', 'rotate(-240 100 100)');
    expect((await wedgeEndpoint()).x).toBeLessThan(100);
    await expect(timerWedge).not.toHaveAttribute('d', initialWedge!);
    expect(Number(await ring.getAttribute('stroke-dashoffset'))).toBeGreaterThan(initialOffset);
    await timer.getByRole('button', { name: 'Pause' }).click();
    await page.clock.fastForward(3000);
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:40');
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(40000);
    await expect(timer.getByLabel('Time remaining')).toHaveText('0:00');
    await expect(timer.getByText('Time is up', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { soundStarts: number }).soundStarts)).toBe(7);
    await page.clock.fastForward(1000);
    expect(await page.evaluate(() => (window as unknown as { soundStarts: number }).soundStarts)).toBe(7);
    await expect(timer.locator('svg .svg-timer__done')).toHaveText('TIME IS UP');
    await expect(timerWedge).toHaveAttribute('d', '');
    expect(Number(await ring.getAttribute('stroke-dashoffset'))).toBeCloseTo(2 * Math.PI * 82, 3);
    await timer.getByRole('button', { name: 'Reset' }).click();
    await expect(timer.getByLabel('Current time')).toBeVisible();
    await expect(slider).toHaveAttribute('aria-valuetext', '0:00');
    await expect(timer.locator('.svg-timer__handle')).toHaveAttribute('cx', '100');
    await expect(timer.locator('.svg-timer__handle')).toHaveAttribute('cy', '18');
    await expect(timer.locator('svg .svg-timer__done')).toHaveCount(0);

    const svg = timer.locator('.svg-timer__face');
    await svg.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const box = await svg.boundingBox();
    if (!box) throw new Error('Missing timer dial');
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const radius = box.width * 82 / 200;
    await page.mouse.move(cx, cy - radius);
    await page.mouse.down();
    await expect(slider).toHaveCSS('outline-style', 'none');
    await expect(timer.locator('output[aria-label="Timer duration"]')).toHaveText('0:00');
    await page.mouse.move(cx - radius, cy, { steps: 8 });
    await expect(timer.locator('.svg-timer__face .svg-timer__time')).toHaveText('15:00');
    await page.mouse.up();
    await expect(slider).toHaveAttribute('aria-valuetext', '15:00');
    await expect(timer.getByLabel('Current time')).toBeVisible();
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(slider).toHaveAttribute('aria-valuetext', '0:00');
    await expect(timer.getByRole('button', { name: 'Start' })).toBeEnabled();
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(1000);
    await expect(timer.getByLabel('Stopwatch elapsed')).toHaveText('0:01.0');
    await timer.getByRole('button', { name: 'Reset' }).click();
    await slider.focus();
    await page.keyboard.press('End');
    await expect(slider).toHaveAttribute('aria-valuetext', '12:00:00');
    await expect(timer.locator('.svg-timer__face .svg-timer__time')).toHaveText('12:00:00');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowUp');
    await timer.getByRole('button', { name: 'Start' }).click();
    await page.clock.fastForward(5000);
    const point = (degrees: number) => ({ x: cx + radius * Math.sin(degrees * Math.PI / 180), y: cy - radius * Math.cos(degrees * Math.PI / 180) });
    const beforeTwelve = point(-10), afterTwelve = point(10);
    await page.mouse.move(afterTwelve.x, afterTwelve.y);
    await page.mouse.down();
    await page.mouse.move(beforeTwelve.x, beforeTwelve.y, { steps: 8 });
    await page.mouse.up();
    await expect(slider).toHaveAttribute('aria-valuetext', '4:00');
    await expect(timer.getByLabel('Current time')).toBeVisible();
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(timer.locator('.svg-timer__handle')).toHaveAttribute('cy', '18');
    await svg.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const clearBox = await svg.boundingBox();
    if (!clearBox) throw new Error('Missing timer dial after clearing flag');
    const clearX = clearBox.x + clearBox.width / 2, clearY = clearBox.y + clearBox.height / 2;
    const clearRadius = clearBox.width * 82 / 200;
    await page.mouse.move(clearX, clearY - clearRadius);
    await page.mouse.down();
    await page.mouse.move(clearX - clearRadius, clearY, { steps: 8 });
    await page.mouse.up();
    await expect(timer.getByRole('slider', { name: 'Timer duration' })).toHaveAttribute('aria-valuetext', '15:00');
    await expect(timer.locator('.svg-timer__handle')).toHaveCount(1);
    await page.locator('#svg-source summary').click();
    await expect(page.locator('#svg-source pre code')).toContainText('deadline');
    for (const width of [1440, 480]) {
        await page.setViewportSize({ width, height: 900 });
        const dimensions = await page.locator('#svg-source pre').evaluate(pre => {
            pre.scrollLeft = pre.scrollWidth;
            return {
                panelWidth: pre.getBoundingClientRect().width,
                sectionWidth: pre.closest('section')!.getBoundingClientRect().width,
                clientWidth: pre.clientWidth,
                scrollWidth: pre.scrollWidth,
                clientHeight: pre.clientHeight,
                scrollHeight: pre.scrollHeight,
                scrollLeft: pre.scrollLeft,
            };
        });
        expect(dimensions.panelWidth).toBeLessThanOrEqual(dimensions.sectionWidth);
        expect(dimensions.scrollWidth).toBeGreaterThan(dimensions.clientWidth);
        expect(dimensions.scrollLeft).toBeGreaterThan(0);
        expect(dimensions.scrollHeight).toBe(dimensions.clientHeight);
    }
});
