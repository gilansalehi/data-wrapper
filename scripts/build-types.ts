// TypeScript emits source .ts specifiers in declarations even with
// rewriteRelativeImportExtensions. Published declarations need .js specifiers
// so both NodeNext and bundler resolution can follow them without source files.
import { readdir, readFile, writeFile } from 'node:fs/promises';

const result = Bun.spawnSync(['bun', 'x', 'tsc', '-p', 'tsconfig.declarations.json'], {
    stdout: 'inherit', stderr: 'inherit',
});
if (result.exitCode !== 0) process.exit(result.exitCode);

for (const file of await readdir('dist/types')) {
    if (!file.endsWith('.d.ts')) continue;
    const path = `dist/types/${file}`;
    const declaration = await readFile(path, 'utf8');
    await writeFile(path, declaration.replace(/(['"]\.\.?\/[^'"]+)\.ts(['"])/g, '$1.js$2'));
}
