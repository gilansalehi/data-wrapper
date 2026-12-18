// Prepare an immutable snapshot locally. Publishing is a separate step.
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { writeReleaseInfo } from './release-info.ts';

const { version } = await Bun.file('package.json').json();
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('package.json must contain a numeric release version');
}

// Keep the existing /types build layout and the already-prepared release URL.
const files = [
    { build: 'data-wrapper.js', release: 'data-wrapper.js' },
    { build: 'data-wrapper.min.js', release: 'data-wrapper.min.js' },
    { build: 'types/data-wrapper.d.ts', release: 'data-wrapper.d.ts' },
];
const checksums: string[] = [];
for (const file of files) {
    const built = await readFile(`dist/${file.build}`);
    const site = await readFile(`site/dist/${file.build}`);
    if (!built.equals(site)) throw new Error(`${file.build} differs from the site build; run bun run build and bun run site:sync`);
    checksums.push(`${createHash('sha256').update(built).digest('hex')}  ${file.release}`);
}
const checksumText = `${checksums.join('\n')}\n`;

const root = 'site/releases';
const destination = `${root}/${version}`;
await mkdir(root, { recursive: true });
try {
    await mkdir(destination);
} catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        // Repeating preparation is safe only when every byte, including the
        // checksum manifest, already matches the newly built artifacts.
        let matches = false;
        try {
            const manifest = await readFile(`${destination}/SHA256SUMS`, 'utf8');
            const actualNames = (await readdir(destination)).sort();
            const expectedNames = ['SHA256SUMS', ...files.map(file => file.release)].sort();
            const matchingFiles = await Promise.all(files.map(async file =>
                (await readFile(`${destination}/${file.release}`)).equals(await readFile(`dist/${file.build}`))));
            matches = manifest === checksumText && actualNames.join('\0') === expectedNames.join('\0')
                && matchingFiles.every(Boolean);
        } catch {
            // Missing or unreadable snapshot files also prevent reuse.
        }
        if (matches) {
            await writeReleaseInfo();
            console.log(`${destination} is already prepared and matches the build.`);
            process.exit(0);
        }
        throw new Error(`${destination} already exists; pinned versions cannot be overwritten`);
    }
    throw error;
}

for (const file of files) {
    await copyFile(`dist/${file.build}`, `${destination}/${file.release}`, constants.COPYFILE_EXCL);
}
await writeFile(`${destination}/SHA256SUMS`, checksumText, { flag: 'wx' });
await writeReleaseInfo();
console.log(`Prepared ${destination}; review and commit the files before deploying.`);
