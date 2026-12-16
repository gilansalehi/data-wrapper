// Real HTML parsing and SVG DOM behavior for basic bindings and events.
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const view = `<script type="module" data-module="@test/svg">
    export let x = 10, label = 'first', status = 'active', box = '0 0 100 100', ratio = 'xMidYMid meet';
    export function select() { x = 25; label = 'second'; status = 'selected'; box = '0 0 200 200'; }
    export let link = 'javascript:alert(1)';
    export function safeLink() { link = '#target'; }
</script>
<button id="safe-link" @click="safeLink">Safe link</button>
<svg id="svg" $viewBox="box" $preserveAspectRatio="ratio" xmlns="http://www.w3.org/2000/svg">
  <circle id="shape" class="base" $cx="x" $stroke-width="x" $class="status" @click="select"></circle>
  <text id="label" $text="label"></text>
  <a id="link" $href="link"><text>link</text></a>
</svg>`;

test.beforeEach(async ({ page }) => {
    await page.route('http://example.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        const body = path === '/dist/data-wrapper.js'
            ? await readFile(new URL('../../dist/data-wrapper.js', import.meta.url))
            : path === '/view.html' ? view
            : `<!doctype html><script>
                // The application normally supplies es-module-shims on browsers
                // without dynamic import-map support. This fixture has one view.
                window.importShim = name => {
                    const maps = [...document.querySelectorAll('script[type="importmap"]')];
                    const url = maps.map(map => JSON.parse(map.textContent).imports?.[name]).find(Boolean);
                    return import(url);
                };
              </script><script type="module" src="/dist/data-wrapper.js"></script><data-wrapper src="/view.html"></data-wrapper>`;
        await route.fulfill({ body, contentType: path.endsWith('.js') ? 'text/javascript' : 'text/html' });
    });
    await page.goto('/');
});

test('parsed SVG bindings update geometry, case-sensitive attributes, classes and text via events', async ({ page }) => {
    const svg = page.locator('#svg');
    const shape = page.locator('#shape');
    await expect(svg).toHaveAttribute('viewBox', '0 0 100 100');
    await expect(svg).toHaveAttribute('preserveAspectRatio', 'xMidYMid meet');
    await expect(shape).toHaveAttribute('cx', '10');
    await expect(shape).toHaveAttribute('stroke-width', '10');
    await expect(shape).toHaveAttribute('class', 'base active');
    await expect(page.locator('#label')).toHaveText('first');
    await shape.dispatchEvent('click');
    await expect(svg).toHaveAttribute('viewBox', '0 0 200 200');
    await expect(shape).toHaveAttribute('cx', '25');
    await expect(shape).toHaveAttribute('class', 'base selected');
    await expect(page.locator('#label')).toHaveText('second');
});

test('parsed SVG links enforce the URL policy and accept a safe fragment', async ({ page }) => {
    const link = page.locator('#link');
    await expect(link).not.toHaveAttribute('href', /.+/);
    await page.locator('#safe-link').click();
    await expect(link).toHaveAttribute('href', '#target');
});
