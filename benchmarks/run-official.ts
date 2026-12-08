import { copyFile, mkdir, stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const checkout = path.resolve(process.env.BENCHMARK_CHECKOUT || path.join(root, '.benchmarks/js-framework-benchmark'));
const adapter = path.join(root, 'benchmarks/js-framework-benchmark');
const quick = process.argv.includes('--quick');
const setupOnly = process.argv.includes('--setup-only');
const operations = [
    '01_run1k',
    '02_replace1k',
    '03_update10th1k_x16',
    '04_select1k',
    '05_swap1k',
    '06_remove-one-1k',
    '07_create10k',
    '08_create1k-after1k_x2',
    '09_clear1k_x8',
];

const exists = async (file: string) => {
    try { await stat(file); return true; }
    catch { return false; }
};

const run = async (args: string[], cwd = root, env = process.env) => {
    console.log(`\n${path.relative(root, cwd) || '.'}> ${args.join(' ')}`);
    const proc = Bun.spawn(args, { cwd, env, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' });
    const code = await proc.exited;
    if (code !== 0) throw new Error(`${args[0]} exited with status ${code}`);
};

if (!(await exists(path.join(checkout, 'package.json')))) {
    await mkdir(path.dirname(checkout), { recursive: true });
    await run(['git', 'clone', '--depth', '1', 'https://github.com/krausest/js-framework-benchmark.git', checkout]);
}

for (const directory of ['server', 'webdriver-ts', 'frameworks/keyed/react-hooks']) {
    const cwd = path.join(checkout, directory);
    if (!(await exists(path.join(cwd, 'node_modules')))
        || (directory.endsWith('react-hooks') && !(await exists(path.join(cwd, 'node_modules/react/package.json'))))) {
        await run(['bun', 'install', '--ignore-scripts'], cwd);
    }
}

const reactDirectory = path.join(checkout, 'frameworks/keyed/react-hooks');
const reactLock = JSON.parse(await Bun.file(path.join(reactDirectory, 'package-lock.json')).text());
const installedReact = JSON.parse(await Bun.file(path.join(reactDirectory, 'node_modules/react/package.json')).text());
if (installedReact.version !== reactLock.packages['node_modules/react'].version) {
    throw new Error(`React version mismatch: installed ${installedReact.version}, package lock ${reactLock.packages['node_modules/react'].version}`);
}

await run(['bun', 'run', 'compile'], path.join(checkout, 'webdriver-ts'));
await run(['bun', 'run', 'build-prod'], path.join(checkout, 'frameworks/keyed/react-hooks'));
await run(['bun', 'run', 'build-prod'], adapter);

const target = path.join(checkout, 'frameworks/keyed/data-wrapper-bench');
await mkdir(path.join(target, 'dist'), { recursive: true });
for (const file of ['index.html', 'view.html', 'package.json', 'package-lock.json']) {
    await copyFile(path.join(adapter, file), path.join(target, file));
}
await copyFile(path.join(adapter, 'dist/data-wrapper.js'), path.join(target, 'dist/data-wrapper.js'));

console.log(`\nBenchmark checkout: ${checkout}`);
console.log('React dependencies and both benchmark builds are ready.');
if (setupOnly) process.exit(0);

const port = process.env.BENCH_PORT || String(await new Promise<number>((resolve, reject) => {
    const socket = createServer();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
        const address = socket.address();
        if (!address || typeof address === 'string') { reject(new Error('Could not choose a benchmark port')); return; }
        socket.close(() => resolve(address.port));
    });
}));

const server = Bun.spawn(['bun', 'index.ts'], {
    cwd: path.join(checkout, 'server'),
    env: { ...process.env, PORT: port },
    stdout: 'inherit',
    stderr: 'inherit',
});

try {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
        if (server.exitCode !== null) throw new Error(`Benchmark server exited with status ${server.exitCode}`);
        try {
            const response = await fetch(`http://127.0.0.1:${port}/ls`);
            if (response.ok) { ready = true; break; }
        } catch { /* Wait for the server to bind. */ }
        await Bun.sleep(200);
    }
    if (!ready) throw new Error(`Benchmark server did not start on port ${port}; set BENCH_PORT to a free port`);

    await run(
        ['bun', 'dist/isKeyed.js', '--framework', 'keyed/data-wrapper-bench', '--headless'],
        path.join(checkout, 'webdriver-ts'),
        { ...process.env, PORT: port },
    );

    const args = [
        'bun', 'dist/benchmarkRunner.js',
        '--framework', 'keyed/data-wrapper-bench', 'keyed/react-hooks', 'keyed/vanillajs',
        '--benchmark', ...operations,
        '--runner', 'playwright', '--headless',
    ];
    if (quick) args.push('--count', '3');
    await run(args, path.join(checkout, 'webdriver-ts'), { ...process.env, PORT: port });

    let browser = process.env.BENCH_BROWSER;
    if (!browser && process.platform === 'darwin') {
        const result = Bun.spawnSync([
            'plutil', '-extract', 'CFBundleShortVersionString', 'raw', '-o', '-',
            '/Applications/Google Chrome.app/Contents/Info.plist',
        ]);
        if (result.exitCode === 0) browser = `Chrome ${result.stdout.toString().trim()}`;
    }
    await run(
        ['bun', 'scripts/import-benchmarks.ts', path.join(checkout, 'webdriver-ts/results')],
        root,
        { ...process.env, BENCH_BROWSER: browser || 'Chrome (version unrecorded)' },
    );
    console.log('\nUpdated site/data/benchmarks.json from this run.');
} finally {
    server.kill();
    await server.exited;
}
