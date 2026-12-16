// Real HTML parsing and SVG DOM behavior for basic bindings and events.
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const view = `<script type="module" data-module="@test/svg">
    export let x = 10, label = 'first', status = 'active', box = '0 0 100 100', ratio = 'xMidYMid meet';
    export let clicks = 0;
    export function select() { clicks++; x = 25; label = 'second'; status = 'selected'; box = '0 0 200 200'; }
    export let paint = 'fill: red; stroke-width: 2';
    export function recolor() { paint = 'fill: blue'; }
    export let items = [{id: 1, x: 10, visible: true}, {id: 2, x: 20, visible: true}, {id: 3, x: 30, visible: true}];
    export let showExtra = true;
    export function swapRows() { items = [items[2], items[1], items[0]]; }
    export function removeRow() { items = items.slice(1); }
    export function toggleExtra() { showExtra = !showExtra; }
    export let link = 'javascript:alert(1)';
    export function safeLink() { link = '#target'; }
</script>
<button id="safe-link" @click="safeLink">Safe link</button>
<button id="recolor" @click="recolor">Recolor</button>
<button id="swap-svg" @click="swapRows">Swap</button>
<button id="remove-svg" @click="removeRow">Remove</button>
<button id="toggle-svg" @click="toggleExtra">Toggle</button>
<svg id="svg" $viewBox="box" $preserveAspectRatio="ratio" xmlns="http://www.w3.org/2000/svg">
  <circle id="shape" class="base" $cx="x" $stroke-width="x" $class="status" $style="paint" @click="select"></circle>
  <text id="label" $text="label"></text>
  <text id="clicks" $text="clicks"></text>
  <a id="link" $href="link"><text>link</text></a>
  <g id="rows"><template *for="item of items"><g class="row"><template *if="item/visible"><circle class="row-shape" $cx="item/x"></circle></template></g></template></g>
  <g id="conditional"><template *if="showExtra"><text class="extra">extra</text></template></g>
  <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">
    <span id="foreign-label" $text="label"></span>
    <data-wrapper id="nested" src="/child.html"></data-wrapper>
  </div></foreignObject>
</svg>`;
const child = `<script type="module" data-module="@test/svg-child">
    export let label = 'child';
    export function changeChild() { label = 'changed child'; }
</script><button id="child-button" @click="changeChild" $text="label"></button>`;

test.beforeEach(async ({ page }) => {
    await page.route('http://example.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        const body = path === '/dist/data-wrapper.js'
            ? await readFile(new URL('../../dist/data-wrapper.js', import.meta.url))
            : path === '/view.html' ? view : path === '/child.html' ? child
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

test('SVG style and foreignObject bindings update without crossing child wrapper scopes', async ({ page }) => {
    const shape = page.locator('#shape');
    const childButton = page.locator('#child-button');
    await expect(shape).toHaveCSS('fill', 'rgb(255, 0, 0)');
    await expect(page.locator('#foreign-label')).toHaveText('first');
    await expect(childButton).toHaveText('child');
    await page.locator('#recolor').click();
    await expect(shape).toHaveCSS('fill', 'rgb(0, 0, 255)');
    await shape.dispatchEvent('click');
    await expect(page.locator('#foreign-label')).toHaveText('second');
    await expect(childButton).toHaveText('child');
    await childButton.dispatchEvent('click');
    await expect(childButton).toHaveText('changed child');
    await expect(page.locator('#foreign-label')).toHaveText('second');
});

test('detached SVG listeners are removed and a reconnected wrapper wires once', async ({ page }) => {
    await expect(page.locator('#clicks')).toHaveText('0');
    await page.locator('#shape').dispatchEvent('click');
    await expect(page.locator('#clicks')).toHaveText('1');
    await page.evaluate(async () => {
        const host = document.querySelector('data-wrapper[src="/view.html"]')!;
        const shape = host.querySelector('#shape')!;
        host.remove();
        await new Promise(resolve => setTimeout(resolve, 0));
        shape.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        document.body.append(host);
    });
    await expect(page.locator('#clicks')).toHaveText('1');
    await page.locator('#shape').dispatchEvent('click');
    await expect(page.locator('#clicks')).toHaveText('2');
});

test('SVG structural templates preserve namespaces, keyed identity and conditional content', async ({ page }) => {
    const rows = page.locator('#rows > g.row');
    await expect(rows).toHaveCount(3);
    await expect(rows.locator('circle')).toHaveCount(3);
    const first = await rows.first().elementHandle();
    expect(await rows.first().evaluate(node => node.namespaceURI)).toBe('http://www.w3.org/2000/svg');
    expect(await rows.first().locator('circle').evaluate(node => node.namespaceURI)).toBe('http://www.w3.org/2000/svg');
    await page.locator('#swap-svg').click();
    await expect(rows.first().locator('circle')).toHaveAttribute('cx', '30');
    expect(await rows.last().evaluate((node, previous) => node === previous, first)).toBe(true);
    await page.locator('#remove-svg').click();
    await expect(rows).toHaveCount(2);
    await expect(page.locator('#conditional .extra')).toHaveCount(1);
    await page.locator('#toggle-svg').click();
    await expect(page.locator('#conditional .extra')).toHaveCount(0);
    await page.locator('#toggle-svg').click();
    await expect(page.locator('#conditional .extra')).toHaveCount(1);
});
