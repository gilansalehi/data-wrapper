import { expect, test } from 'bun:test';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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
        await mkdir(path.join(pkg, 'dist', 'types'));
        await cp('dist/types/data-wrapper.d.ts', path.join(pkg, 'dist', 'types', 'data-wrapper.d.ts'));
        await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
        await writeFile(path.join(root, 'consumer.ts'), `
            import { action, flush, pURL, DW_DIRECTIVES, DW_FORMATTERS, nearestItem, emit, on, q } from 'data-wrapper';
            import type { ComponentContext, ComponentFactory, ComponentInstance, ComponentModule, ComponentProps,
                DirectiveContext, DirectiveHandler, DirectiveUpdater, DispatchDetail, Formatter, Item, Off, Owner,
                RowOwner, Scope } from 'data-wrapper';
            type PublicTypes = [ComponentContext, ComponentInstance, ComponentModule, ComponentProps,
                DirectiveContext, DirectiveHandler, DirectiveUpdater, DispatchDetail, Item, Off, Owner, RowOwner];
            const scope: Scope = 'row';
            const factory: ComponentFactory = ({ url }) => ({ hostname: url.hostname });
            const formatter: Formatter = value => value;
            action(() => scope);
            pURL('value');
            void [factory, formatter, DW_DIRECTIVES, DW_FORMATTERS, flush, nearestItem, emit, on, q];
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

test('0.1.0 declarations match the archived module and its historical API', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dw-legacy-types-test-'));
    try {
        for (const file of ['data-wrapper.js', 'data-wrapper.d.ts']) {
            await cp(`site/releases/0.1.0/${file}`, path.join(root, file));
        }
        const js = await readFile(path.join(root, 'data-wrapper.js'), 'utf8');
        expect(new Bun.Transpiler({ loader: 'js' }).scan(js).exports.sort()).toEqual([
            'DW_DIRECTIVES', 'DW_FORMATTERS', 'action', 'emit', 'flush', 'nearestItem', 'on', 'p', 'pURL', 'q',
        ].sort());
        await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
        await writeFile(path.join(root, 'consumer.ts'), `
            import { action, flush, p, pURL, DW_DIRECTIVES, DW_FORMATTERS, emit, on, q, nearestItem } from './data-wrapper.js';
            import type { ComponentContext, ComponentFactory, ComponentInstance, ComponentModule, ComponentProps,
                DirectiveContext, DirectiveHandler, DirectiveUpdater, DispatchDetail, Formatter, Item, Off } from './data-wrapper.js';
            const relative: boolean = p('./name').isRel;
            const parent: number = pURL('../name').parent;
            const factory: ComponentFactory = () => ({});
            action(() => relative);
            void [parent, factory, flush, DW_DIRECTIVES, DW_FORMATTERS, emit, on, q, nearestItem];
            // @ts-expect-error Scope was not exported by this version.
            import type { Scope } from './data-wrapper.js';
            // @ts-expect-error The newer pURL shape does not apply to 0.1.0.
            p('name').scope;
        `);
        const tsc = path.resolve('node_modules/typescript/bin/tsc');
        for (const mode of ['bundler', 'nodenext']) {
            await writeFile(path.join(root, 'tsconfig.json'), JSON.stringify({
                compilerOptions: { noEmit: true, strict: true, skipLibCheck: false, target: 'ESNext',
                    module: mode === 'bundler' ? 'ESNext' : 'NodeNext', moduleResolution: mode,
                    lib: ['ESNext', 'DOM', 'DOM.Iterable'], types: [] }, include: ['consumer.ts'],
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
