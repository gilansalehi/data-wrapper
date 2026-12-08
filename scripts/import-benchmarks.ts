import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const benchmarkCheckout = process.env.BENCHMARK_CHECKOUT || path.join(root, '.benchmarks/js-framework-benchmark');
const resultsDir = path.resolve(process.argv[2] || path.join(benchmarkCheckout, 'webdriver-ts/results'));

const operations = [
    ['01_run1k', 'Create 1,000 rows'],
    ['02_replace1k', 'Replace 1,000 rows'],
    ['03_update10th1k_x16', 'Update every 10th row'],
    ['04_select1k', 'Select a row'],
    ['05_swap1k', 'Swap two rows'],
    ['06_remove-one-1k', 'Remove one row'],
    ['07_create10k', 'Create 10,000 rows'],
    ['08_create1k-after1k_x2', 'Append 1,000 rows'],
    ['09_clear1k_x8', 'Clear 1,000 rows'],
] as const;

const frameworks = [
    { key: 'dataWrapper', pattern: /^data-wrapper-bench-v[^/]+-keyed$/, label: 'data-wrapper' },
    { key: 'react', pattern: /^react-hooks-v[^/]+-keyed$/, label: 'React Hooks' },
    { key: 'vanilla', pattern: /^vanillajs-keyed$/, label: 'VanillaJS' },
] as const;

type UpstreamResult = {
    framework: string;
    keyed: boolean;
    benchmark: string;
    type: string;
    values: { total: { median: number; values: number[] } };
};

const loaded = new Map<string, UpstreamResult>();
const modificationTimes: number[] = [];
const present: string[] = [];
const availableFiles = await readdir(resultsDir);

for (const framework of frameworks) {
    const candidates = availableFiles
        .filter(file => file.endsWith(`_${operations[0][0]}.json`))
        .map(file => file.slice(0, -`_${operations[0][0]}.json`.length))
        .filter(name => framework.pattern.test(name));
    const filePrefix = candidates.length
        ? (await Promise.all(candidates.map(async name => ({
            name,
            modified: (await stat(`${resultsDir}/${name}_${operations[0][0]}.json`)).mtimeMs,
        })))).sort((a, b) => b.modified - a.modified)[0].name
        : null;
    if (!filePrefix) continue;
    let found = 0;
    for (const [id] of operations) {
        const file = `${resultsDir}/${filePrefix}_${id}.json`;
        let raw: string;
        try { raw = await readFile(file, 'utf8'); }
        catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
            throw error;
        }
        const result = JSON.parse(raw) as UpstreamResult;
        if (result.framework !== filePrefix || result.benchmark !== id || result.type !== 'cpu'
            || result.keyed !== true || !Number.isFinite(result.values?.total?.median)
            || !Array.isArray(result.values.total.values) || !result.values.total.values.length) {
            throw new Error(`Invalid upstream result: ${file}`);
        }
        loaded.set(`${framework.key}/${id}`, result);
        modificationTimes.push((await stat(file)).mtimeMs);
        found++;
    }
    if (found && found !== operations.length) {
        throw new Error(`${framework.label} has ${found}/${operations.length} results; import only complete runs`);
    }
    if (found) present.push(framework.key);
}

if (!present.includes('dataWrapper') || !present.includes('vanilla')) {
    throw new Error('The data-wrapper and VanillaJS results are required');
}
if (Math.max(...modificationTimes) - Math.min(...modificationTimes) > 2 * 60 * 60 * 1000) {
    throw new Error('Result files span more than two hours; rerun all frameworks together');
}
for (const [id] of operations) {
    const counts = frameworks
        .map(({ key }) => loaded.get(`${key}/${id}`)?.values.total.values.length)
        .filter((count): count is number => count !== undefined);
    if (new Set(counts).size !== 1) throw new Error(`Frameworks have different sample counts for ${id}`);
}

const checkout = path.resolve(resultsDir, '../..');
let harnessCommit = 'unrecorded';
try { harnessCommit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: checkout }).toString().trim(); }
catch { /* Keep the report usable if results were copied without the checkout. */ }

const browser = process.env.BENCH_BROWSER || 'Chrome (version unrecorded)';
const report = {
    source: 'krausest/js-framework-benchmark',
    harnessCommit,
    browser,
    recordedAt: new Date(Math.max(...modificationTimes)).toISOString(),
    iterations: loaded.get(`dataWrapper/${operations[0][0]}`)!.values.total.values.length,
    note: 'Local preliminary comparison; median total duration in milliseconds, lower is better. Not an official published ranking.',
    frameworks: frameworks.map(({ key, label }) => ({ key, label, present: present.includes(key) })),
    rows: operations.map(([id, label]) => ({
        id,
        label,
        values: Object.fromEntries(frameworks.map(({ key }) => [key, loaded.get(`${key}/${id}`)
            ? {
                medianMs: loaded.get(`${key}/${id}`)!.values.total.median,
                samplesMs: loaded.get(`${key}/${id}`)!.values.total.values,
            }
            : null])),
    })),
};

await mkdir('site/data', { recursive: true });
await writeFile('site/data/benchmarks.json', `${JSON.stringify(report, null, 2)}\n`);
console.log(`Imported ${operations.length} operations for ${present.join(', ')} into site/data/benchmarks.json`);
