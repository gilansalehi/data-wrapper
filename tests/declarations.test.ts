import { expect, test } from 'bun:test';
import { cp, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('built declarations resolve from the package in bundler and NodeNext projects', async () => {
    const build = Bun.spawnSync([process.execPath, 'scripts/build-types.ts'], { stdout: 'pipe', stderr: 'pipe' });
    expect(build.stderr.toString()).toBe('');
    expect(build.exitCode).toBe(0);

    const root = await mkdtemp(path.join(tmpdir(), 'dw-types-test-'));
    try {
        const pkg = path.join(root, 'node_modules', 'data-wrapper');
        await mkdir(path.join(pkg, 'dist'), { recursive: true });
        await cp('package.json', path.join(pkg, 'package.json'));
        await cp('dist/data-wrapper.d.ts', path.join(pkg, 'dist', 'data-wrapper.d.ts'));
        await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
        await writeFile(path.join(root, 'consumer.ts'), `
            import { action, flush, pURL, DW_DIRECTIVES, DW_FORMATTERS, nearestItem, emit, on, q } from 'data-wrapper';
            import type { ComponentContext, ComponentFactory, ComponentInstance, ComponentModule, ComponentProps,
                DirectiveContext, DirectiveHandler, DirectiveUpdater, DispatchDetail, Formatter, Item, Off, Owner,
                RowOwner, Scope } from 'data-wrapper';
            import { action as relativeAction } from './node_modules/data-wrapper/dist/data-wrapper.js';
            type PublicTypes = [ComponentContext, ComponentInstance, ComponentModule, ComponentProps,
                DirectiveContext, DirectiveHandler, DirectiveUpdater, DispatchDetail, Item, Off, Owner, RowOwner];
            const scope: Scope = 'row';
            const factory: ComponentFactory = ({ url }) => ({ hostname: url.hostname });
            const formatter: Formatter = value => value;
            action(() => scope);
            pURL('value');
            void [factory, formatter, DW_DIRECTIVES, DW_FORMATTERS, flush, nearestItem, emit, on, q, relativeAction];
            // @ts-expect-error internal engine functions are not package exports
            import { wake } from 'data-wrapper';
            // @ts-expect-error invalid scope values must be rejected
            const invalid: Scope = 'invented';
            void invalid;
        `);
        const tsc = path.resolve('node_modules/typescript/bin/tsc');
        for (const mode of ['bundler', 'nodenext']) {
            await writeFile(path.join(root, 'tsconfig.json'), JSON.stringify({
                compilerOptions: { noEmit: true, strict: true, skipLibCheck: false,
                    target: 'ESNext', module: mode === 'bundler' ? 'ESNext' : 'NodeNext',
                    moduleResolution: mode, lib: ['ESNext', 'DOM', 'DOM.Iterable'], types: [] },
                include: ['consumer.ts'],
            }));
            const result = Bun.spawnSync([process.execPath, tsc, '-p', path.join(root, 'tsconfig.json')],
                { cwd: root, stdout: 'pipe', stderr: 'pipe' });
            expect(`${mode}: ${result.stdout}${result.stderr}`).toBe(`${mode}: `);
            expect(result.exitCode).toBe(0);
        }
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
