// Instrumented diagnostic: operation counts only, not benchmark timings.
import { chromium } from '@playwright/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { cpus, platform, release, arch } from 'node:os';

const bundle = new URL('../dist/data-wrapper.js', import.meta.url);
const adapter = new URL('./js-framework-benchmark/', import.meta.url);
const source = await readFile(new URL('view.html', adapter), 'utf8');
const extra = `
    export const setupDiagnostic = () => { rows = buildRows(Number(document.body.dataset.size)); selectedId = null; };
    export const diagnose = () => {
        const op = document.body.dataset.operation;
        const next = [...rows];
        if (op === 'remove') next.splice(3, 1);
        if (op === 'append') next.push(...buildRows(100));
        if (op === 'replace') { rows = buildRows(next.length); return; }
        if (op === 'swap-adjacent') [next[3], next[4]] = [next[4], next[3]];
        if (op === 'swap-distant') [next[1], next[next.length - 2]] = [next[next.length - 2], next[1]];
        rows = next;
    };
`;
const view = source.replace('</script>', `${extra}</script>`).replace('<div id="main">', '<button id="diagnostic-setup" @click="setupDiagnostic"></button><button id="diagnostic-run" @click="diagnose"></button><div id="main">');
const browser = await chromium.launch();
const results: unknown[] = [];
try {
    const page = await browser.newPage();
    await page.route('http://example.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        const body = path.endsWith('/view.html') ? view : path.endsWith('/dist/data-wrapper.js')
            ? await readFile(bundle) : path.endsWith('.css') ? '' : await readFile(new URL('index.html', adapter));
        await route.fulfill({ body, contentType: path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html' });
    });
    await page.goto('http://example.test/frameworks/keyed/data-wrapper/');
    await page.locator('#diagnostic-setup').waitFor();
    for (const size of [100, 1000, 10000]) {
        for (const operation of ['remove', 'append', 'replace', 'swap-adjacent', 'swap-distant']) {
            const result = await page.evaluate(async ({ size, operation }) => {
                document.body.dataset.size = String(size);
                document.body.dataset.operation = operation;
                const setup = document.querySelector<HTMLElement>('#diagnostic-setup')!;
                const run = document.querySelector<HTMLElement>('#diagnostic-run')!;
                setup.click();
                await new Promise<void>(resolve => setTimeout(resolve, 0));
                const tbody = document.querySelector('tbody')!;
                const ids = () => Array.from(tbody.querySelectorAll('tr'), tr => tr.firstElementChild?.textContent ?? '');
                const before = ids();
                const expected = [...before];
                if (operation === 'remove') expected.splice(3, 1);
                if (operation === 'swap-adjacent') [expected[3], expected[4]] = [expected[4], expected[3]];
                if (operation === 'swap-distant') [expected[1], expected[expected.length - 2]] = [expected[expected.length - 2], expected[1]];
                let inserts = 0, moves = 0, removals = 0;
                const insert = Node.prototype.insertBefore;
                const remove = Element.prototype.remove;
                Node.prototype.insertBefore = function<T extends Node>(node: T, child: Node | null): T {
                    if (this === tbody && node instanceof HTMLTableRowElement) { if (node.parentNode === tbody) moves++; else inserts++; }
                    return insert.call(this, node, child) as T;
                };
                Element.prototype.remove = function() { if (this.parentNode === tbody && this instanceof HTMLTableRowElement) removals++; return remove.call(this); };
                let mutationRecords = 0;
                const observer = new MutationObserver(records => { mutationRecords += records.length; });
                observer.observe(tbody, { subtree: true, childList: true, attributes: true, characterData: true });
                try {
                    run.click();
                    await new Promise<void>(resolve => setTimeout(resolve, 0));
                    mutationRecords += observer.takeRecords().length;
                    const after = ids();
                    const oldIds = new Set(before);
                    const valid = operation === 'append' ? after.length === size + 100 && before.every((id, i) => after[i] === id)
                        : operation === 'replace' ? after.length === size && after.every(id => !oldIds.has(id))
                        : JSON.stringify(after) === JSON.stringify(expected);
                    if (!valid) throw new Error(`Unexpected row order for ${size} ${operation}`);
                    return { size, operation, inserts, moves, removals, mutationRecords };
                } finally { observer.disconnect(); Node.prototype.insertBefore = insert; Element.prototype.remove = remove; }
            }, { size, operation });
            results.push(result);
        }
    }
} finally { await browser.close(); }
const report = { kind: 'instrumented DOM diagnostic; not timing results', recordedAt: new Date().toISOString(), browser: browser.version(), system: { platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model }, results };
await mkdir('benchmarks/results', { recursive: true });
await writeFile('benchmarks/results/list-diagnostics.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
