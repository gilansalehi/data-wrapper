// Prepare an immutable snapshot locally. Publishing is a separate step.
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const { version } = await Bun.file('package.json').json();
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('package.json must contain a numeric release version');
}

const declarations = (await readdir('dist/types')).filter(file => file.endsWith('.d.ts')).sort();
if (!declarations.includes('index.d.ts')) throw new Error('Missing type declarations; run bun run build');
const files = ['data-wrapper.js', 'data-wrapper.min.js', ...declarations.map(file => `types/${file}`)];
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
await mkdir(`${destination}/types`);
for (const file of files) {
    await copyFile(`dist/${file}`, `${destination}/${file}`, constants.COPYFILE_EXCL);
    const hash = createHash('sha256').update(await readFile(`${destination}/${file}`)).digest('hex');
    checksums.push(`${hash}  ${file}`);
}
await writeFile(`${destination}/SHA256SUMS`, `${checksums.join('\n')}\n`, { flag: 'wx' });
console.log(`Prepared ${destination}; review and commit the files before deploying.`);
