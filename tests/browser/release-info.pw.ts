import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('release views use the current metadata and show historical notes', async ({ page }) => {
    const info = {
        package: { name: 'data-wrapper', version: '0.2.0', type: 'module', main: './dist/data-wrapper.js',
            module: './dist/data-wrapper.js', exports: './dist/data-wrapper.js', types: './dist/types/data-wrapper.d.ts',
            files: ['dist'], license: 'MIT', homepage: 'https://data-wrapper.org' },
        releases: [
            { version: '0.2.0', files: ['data-wrapper.js'], notes: [] },
            { version: '0.1.1', files: ['data-wrapper.js'], notes: ['An earlier change.'] },
        ],
    };
    await page.route('http://example.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html>
            <script type="importmap">{"imports":{"data-wrapper":"/dist/data-wrapper.js","state/":"/state/"}}</script>
            <script type="module" src="/dist/data-wrapper.js"></script>
            <data-wrapper src="/views/info/versions.html"></data-wrapper>
            <data-wrapper src="/views/info/changelog.html"></data-wrapper>
            <data-wrapper src="/views/info/package.html"></data-wrapper>` });
        if (path === '/data/release-info.json') return route.fulfill({ json: info });
        const allowed = ['/dist/data-wrapper.js', '/state/release.js', '/views/info/versions.html',
            '/views/info/changelog.html', '/views/info/package.html'];
        if (!allowed.includes(path)) throw new Error(`Unexpected request: ${path}`);
        return route.fulfill({ body: await readFile(new URL(`../../site${path}`, import.meta.url)),
            contentType: path.endsWith('.js') ? 'text/javascript' : 'text/html' });
    });
    await page.goto('/');
    await expect(page.locator('#builds')).toContainText('Current development build: 0.2.0');
    await expect(page.locator('#builds > ul > li')).toHaveCount(2);
    await expect(page.locator('#builds > ul > li').first().locator('a').first()).toHaveAttribute('href', '/releases/0.2.0/data-wrapper.js');
    await expect(page.locator('#releases h2')).toHaveText(['0.2.0', '0.1.1']);
    await expect(page.locator('#releases')).toContainText('An earlier change.');
    await expect(page.locator('#releases')).toContainText('Release notes have not been added.');
    await expect(page.locator('#info-package')).toContainText('0.2.0');
});
