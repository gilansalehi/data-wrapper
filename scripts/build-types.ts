// Bundle TypeScript's emitted declarations into one file without a second
// copy of the public types or a declaration-bundler dependency.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';

const temp = await mkdtemp(path.join(tmpdir(), 'dw-types-'));
try {
    const result = Bun.spawnSync(['bun', 'x', 'tsc', '-p', 'tsconfig.declarations.json', '--outDir', temp], {
        stdout: 'inherit', stderr: 'inherit',
    });
    if (result.exitCode !== 0) throw new Error('TypeScript declaration generation failed');

    const modules = new Map<string, string>();
    const moduleName = (specifier: string) => {
        const match = /^\.\/([\w-]+)\.(?:ts|js)$/.exec(specifier);
        if (!match) throw new Error(`Unsupported declaration import: ${specifier}`);
        return match[1];
    };
    const namespace = (name: string) => `_dw_${name.replaceAll('-', '_')}`;
    const readModule = async (name: string): Promise<ts.SourceFile> => {
        const file = `${name}.d.ts`;
        return ts.createSourceFile(file, await readFile(path.join(temp, file), 'utf8'),
            ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    };
    const render = async (name: string): Promise<void> => {
        if (modules.has(name)) return;
        // Reserve the name before traversing dependencies, including cycles.
        modules.set(name, '');
        const source = await readModule(name);
        const imports = new Map<string, string>();
        const statements: string[] = [];
        for (const statement of source.statements) {
            if (ts.isImportDeclaration(statement)) {
                if (!ts.isStringLiteral(statement.moduleSpecifier)) throw new Error('Unexpected declaration import');
                if (!statement.importClause) continue; // Runtime-only custom-element registration.
                const dependency = moduleName(statement.moduleSpecifier.text);
                await render(dependency);
                const bindings = statement.importClause.namedBindings;
                if (statement.importClause.name || !bindings || !ts.isNamedImports(bindings)) {
                    throw new Error(`Unsupported declaration import in ${name}`);
                }
                for (const binding of bindings.elements) {
                    const target = `${namespace(dependency)}.${binding.propertyName?.text ?? binding.name.text}`;
                    imports.set(binding.name.text, target);
                    statements.push(`import ${binding.name.text} = ${target};`);
                }
            } else if (ts.isExportDeclaration(statement)) {
                if (!statement.exportClause) throw new Error(`Unsupported declaration export in ${name}`);
                if (!ts.isNamedExports(statement.exportClause)) throw new Error(`Unsupported declaration export in ${name}`);
                const dependency = statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)
                    ? moduleName(statement.moduleSpecifier.text) : undefined;
                if (dependency) await render(dependency);
                for (const binding of statement.exportClause.elements) {
                    const original = binding.propertyName?.text ?? binding.name.text;
                    const target = dependency ? `${namespace(dependency)}.${original}` : imports.get(original);
                    if (!target) throw new Error(`Unresolved declaration export ${original} in ${name}`);
                    statements.push(`export import ${binding.name.text} = ${target};`);
                }
            } else {
                // The emitted declarations are already ambient inside a namespace.
                const text = statement.getText(source).replace(/\bdeclare\s+(?=(?:class|function|const|let|var)\b)/, '');
                statements.push(text);
            }
        }
        modules.set(name, statements.join('\n'));
    };

    await render('index');
    const index = modules.get('index')!;
    modules.delete('index');
    const blocks = [...modules].map(([name, body]) => `declare namespace ${namespace(name)} {\n${body}\n}`);
    await rm('dist/types', { recursive: true, force: true });
    await mkdir('dist/types', { recursive: true });
    await writeFile('dist/types/data-wrapper.d.ts', `// Generated from src/lib; do not edit.\n${blocks.join('\n\n')}\n\n${index}\n`);
    await rm('dist/data-wrapper.d.ts', { force: true });
} finally {
    await rm(temp, { recursive: true, force: true });
}
