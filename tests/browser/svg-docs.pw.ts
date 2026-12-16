import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('documentation SVG example reverses the existing circles', async ({ page }) => {
    await page.route('http://example.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        const body = path === '/dist/data-wrapper.js'
            ? await readFile(new URL('../../site/dist/data-wrapper.js', import.meta.url))
            : path === '/view.html' ? await readFile(new URL('../../site/views/docs/directives.html', import.meta.url))
            : `<!doctype html><script>
                window.importShim = name => {
                    const maps = [...document.querySelectorAll('script[type="importmap"]')];
                    return import(maps.map(map => JSON.parse(map.textContent).imports?.[name]).find(Boolean));
                };
              </script><script type="module" src="/dist/data-wrapper.js"></script><data-wrapper src="/view.html"></data-wrapper>`;
        await route.fulfill({ body, contentType: path.endsWith('.js') ? 'text/javascript' : 'text/html' });
    });
    await page.goto('/');
    const circles = page.locator('#svg-example circle');
    await expect(circles).toHaveCount(3);
    const first = await circles.first().elementHandle();
    await expect(circles.first()).toHaveAttribute('fill', '#2463eb');
    await page.locator('#svg-reverse').click();
    await expect(circles.first()).toHaveAttribute('fill', '#15946e');
    await expect(circles.first()).toHaveAttribute('cx', '30');
    expect(await circles.last().evaluate((node, previous) => node === previous, first)).toBe(true);
});
