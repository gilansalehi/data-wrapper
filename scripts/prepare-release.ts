// Prepare an immutable snapshot locally. Publishing is a separate step.
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const { version } = await Bun.file('package.json').json();
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('package.json must contain a numeric release version');
}

const files = ['data-wrapper.js', 'data-wrapper.min.js', 'data-wrapper.d.ts'];
for (const file of files) {
    const built = await readFile(`dist/${file}`);
    const site = await readFile(`site/dist/${file}`);
    if (!built.equals(site)) throw new Error(`${file} differs from the site build; run bun run build and bun run site:sync`);
}

const root = 'site/releases';
const destination = `${root}/${version}`;
await mkdir(root, { recursive: true });
try {
    await mkdir(destination);
} catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new Error(`${destination} already exists; pinned versions cannot be overwritten`);
    }
    throw error;
}

const checksums: string[] = [];
for (const file of files) {
    await copyFile(`dist/${file}`, `${destination}/${file}`, constants.COPYFILE_EXCL);
    const hash = createHash('sha256').update(await readFile(`${destination}/${file}`)).digest('hex');
    checksums.push(`${hash}  ${file}`);
}
await writeFile(`${destination}/SHA256SUMS`, `${checksums.join('\n')}\n`, { flag: 'wx' });
console.log(`Prepared ${destination}; review and commit the files before deploying.`);
