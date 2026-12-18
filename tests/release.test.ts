import { expect, test } from 'bun:test';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/prepare-release.ts', import.meta.url));
const checkSite = fileURLToPath(new URL('../scripts/check-site.ts', import.meta.url));

test('release preparation snapshots matching builds and refuses to overwrite them', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dw-release-test-'));
    try {
        await mkdir(path.join(root, 'dist'));
        await mkdir(path.join(root, 'site', 'dist'), { recursive: true });
        await writeFile(path.join(root, 'package.json'), JSON.stringify({ version: '0.1.1' }));
        for (const file of ['data-wrapper.js', 'data-wrapper.min.js']) {
            await writeFile(path.join(root, 'dist', file), `build ${file}`);
            await writeFile(path.join(root, 'site', 'dist', file), `build ${file}`);
        }
        const run = () => Bun.spawnSync([process.execPath, script], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
        expect(run().exitCode).toBe(0);
        const snapshot = path.join(root, 'site', 'releases', '0.1.1');
        expect(await readFile(path.join(snapshot, 'data-wrapper.js'), 'utf8')).toBe('build data-wrapper.js');
        expect(await readFile(path.join(snapshot, 'SHA256SUMS'), 'utf8')).toContain('data-wrapper.min.js');
        const second = run();
        expect(second.exitCode).not.toBe(0);
        expect(second.stderr.toString()).toContain('pinned versions cannot be overwritten');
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
