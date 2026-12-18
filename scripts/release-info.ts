import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// The public site receives only the package fields it displays, not package.json.
export async function releaseInfo() {
    const pkg = JSON.parse(await readFile('package.json', 'utf8'));
    const notes: Record<string, string[]> = JSON.parse(await readFile('site/data/changelog.json', 'utf8'));
    const entries = await readdir('site/releases', { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
    });
    const versions = entries.filter(entry => entry.isDirectory() && /^\d+\.\d+\.\d+$/.test(entry.name))
        .map(entry => entry.name).sort((a, b) => {
            const x = a.split('.').map(Number), y = b.split('.').map(Number);
            return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
        });
    const releases = [];
    for (const version of versions) {
        const root = `site/releases/${version}`;
        const manifest = await readFile(`${root}/SHA256SUMS`, 'utf8');
        const files = manifest.trim().split('\n').map(line => {
            const match = /^([a-f0-9]{64})  ([\w.-]+)$/.exec(line);
            if (!match) throw new Error(`Invalid checksum in ${root}/SHA256SUMS`);
            return { hash: match[1], name: match[2] };
        });
        if (!files.some(file => file.name === 'data-wrapper.js')) throw new Error(`${root} has no module build`);
        for (const file of files) {
            const hash = createHash('sha256').update(await readFile(`${root}/${file.name}`)).digest('hex');
            if (hash !== file.hash) throw new Error(`Checksum mismatch: ${root}/${file.name}`);
        }
        releases.push({ version, files: files.map(file => file.name), notes: notes[version] ?? [] });
    }
    return {
        package: { name: pkg.name, version: pkg.version, type: pkg.type, main: pkg.main,
            module: pkg.module, exports: pkg.exports?.['.']?.import, types: pkg.types,
            files: pkg.files, license: pkg.license, homepage: pkg.homepage },
        releases,
    };
}

export async function writeReleaseInfo() {
    await writeFile('site/data/release-info.json', `${JSON.stringify(await releaseInfo(), null, 2)}\n`);
}
