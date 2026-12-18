import { expect, test } from 'bun:test';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const script = fileURLToPath(new URL('../scripts/prepare-release.ts', import.meta.url));
const checkSite = fileURLToPath(new URL('../scripts/check-site.ts', import.meta.url));

test('release preparation snapshots matching builds and refuses to overwrite them', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dw-release-test-'));
    try {
        await mkdir(path.join(root, 'dist'));
        await mkdir(path.join(root, 'site', 'dist'), { recursive: true });
        await mkdir(path.join(root, 'dist', 'types'));
        await mkdir(path.join(root, 'site', 'dist', 'types'));
        await mkdir(path.join(root, 'site', 'data'));
        await writeFile(path.join(root, 'site', 'data', 'changelog.json'), '{}');
        await writeFile(path.join(root, 'package.json'), JSON.stringify({ version: '0.1.1' }));
        for (const file of ['data-wrapper.js', 'data-wrapper.min.js', 'types/data-wrapper.d.ts']) {
            await writeFile(path.join(root, 'dist', file), `build ${file}`);
            await writeFile(path.join(root, 'site', 'dist', file), `build ${file}`);
        }
        const run = () => Bun.spawnSync([process.execPath, script], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
        expect(run().exitCode).toBe(0);
        const snapshot = path.join(root, 'site', 'releases', '0.1.1');
        expect(await readFile(path.join(snapshot, 'data-wrapper.js'), 'utf8')).toBe('build data-wrapper.js');
        expect(await readFile(path.join(snapshot, 'SHA256SUMS'), 'utf8')).toContain('data-wrapper.min.js');
        expect(await readFile(path.join(snapshot, 'data-wrapper.d.ts'), 'utf8')).toBe('build types/data-wrapper.d.ts');
        expect(await readFile(path.join(snapshot, 'SHA256SUMS'), 'utf8')).toContain('data-wrapper.d.ts');
        expect(run().exitCode).toBe(0);
        const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
        expect(git('init', '-q').exitCode).toBe(0);
        expect(git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '--allow-empty', '-qm', 'initial').exitCode).toBe(0);
        const check = () => Bun.spawnSync([process.execPath, checkSite], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
        expect(check().stderr.toString()).not.toContain('release information is stale');
        await writeFile(path.join(root, 'site', 'data', 'changelog.json'), '{"0.1.1":["new note"]}');
        expect(check().stderr.toString()).toContain('release information is stale');
        expect(run().exitCode).toBe(0);
        expect(check().stderr.toString()).not.toContain('release information is stale');
        await writeFile(path.join(snapshot, 'data-wrapper.d.ts'), 'changed');
        const changed = run();
        expect(changed.exitCode).not.toBe(0);
        expect(changed.stderr.toString()).toContain('pinned versions cannot be overwritten');
        expect(await readFile(path.join(snapshot, 'data-wrapper.js'), 'utf8')).toBe('build data-wrapper.js');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('site check rejects changes or removal of committed pinned assets', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dw-pinned-test-'));
    try {
        const destination = path.join(root, 'site', 'releases', '0.1.0');
        await mkdir(destination, { recursive: true });
        const file = path.join(destination, 'data-wrapper.js');
        await writeFile(file, 'original');
        const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
        expect(git('init', '-q').exitCode).toBe(0);
        expect(git('add', 'site').exitCode).toBe(0);
        expect(git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'snapshot').exitCode).toBe(0);
        const check = () => Bun.spawnSync([process.execPath, checkSite], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
        expect(check().exitCode).toBe(0);
        await writeFile(file, 'changed');
        expect(check().stderr.toString()).toContain('pinned release changed or removed');
        await rm(file);
        expect(check().stderr.toString()).toContain('pinned release changed or removed');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('site check rejects stale build measurements', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dw-metrics-test-'));
    try {
        await mkdir(path.join(root, 'site', 'dist'), { recursive: true });
        await mkdir(path.join(root, 'site', 'data'), { recursive: true });
        await mkdir(path.join(root, 'site', 'views', 'info'), { recursive: true });
        await mkdir(path.join(root, 'src', 'lib'), { recursive: true });
        await writeFile(path.join(root, 'package.json'), JSON.stringify({ version: '0.1.1' }));
        await writeFile(path.join(root, 'src', 'lib', 'index.ts'), 'export {};\n');
        const esm = Buffer.from('esm build');
        const min = Buffer.from('min build');
        await writeFile(path.join(root, 'site', 'dist', 'data-wrapper.js'), esm);
        await writeFile(path.join(root, 'site', 'dist', 'data-wrapper.min.js'), min);
        const measure = (bytes: Buffer) => ({ raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length,
            sha256: createHash('sha256').update(bytes).digest('hex') });
        const sourceSha256 = createHash('sha256').update('index.ts').update('\0').update('export {};\n').update('\0').digest('hex');
        const metrics = { version: '0.1.1', sourceLines: 1, sourceSha256, esm: measure(esm), min: measure(min) };
        await writeFile(path.join(root, 'site', 'data', 'build-metrics.json'), JSON.stringify(metrics));
        await writeFile(path.join(root, 'site', 'views', 'info', 'size.html'), `<script>
            export const esmBytes = '${metrics.esm.raw}';
            export const esmGzipBytes = '${metrics.esm.gzip}';
            export const minBytes = '${metrics.min.raw}';
            export const minGzipBytes = '${metrics.min.gzip}';
        </script>`);
        const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
        expect(git('init', '-q').exitCode).toBe(0);
        expect(git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '--allow-empty', '-qm', 'initial').exitCode).toBe(0);
        const check = () => Bun.spawnSync([process.execPath, checkSite], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
        expect(check().exitCode).toBe(0);
        await writeFile(path.join(root, 'site', 'dist', 'data-wrapper.min.js'), 'different');
        expect(check().stderr.toString()).toContain('build measurements do not match site/dist/data-wrapper.min.js');
        await writeFile(path.join(root, 'site', 'dist', 'data-wrapper.min.js'), min);
        await writeFile(path.join(root, 'src', 'lib', 'index.ts'), 'export {x};\n');
        expect(check().stderr.toString()).toContain('build measurements do not match the package version or source');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
