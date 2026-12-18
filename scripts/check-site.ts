import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { releaseInfo } from './release-info.ts';

const root = "site";
const siteOrigin = "https://data-wrapper.org";

const glob = new Bun.Glob("**/*");

const files: string[] = [];
for await (const file of glob.scan({ cwd: root, onlyFiles: true })) files.push(file);

const htmlFiles = files.filter(file => file.endsWith(".html"));
const cssFiles = files.filter(file => file.endsWith(".css"));

const errors: string[] = [];

if (await Bun.file('site/data/changelog.json').exists() || await Bun.file('site/data/release-info.json').exists()) {
    try {
        const expected = await releaseInfo();
        const actual = await Bun.file('site/data/release-info.json').json();
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            errors.push('release information is stale; run bun run release:prepare');
        }
    } catch (error) {
        errors.push(`could not verify release information: ${error instanceof Error ? error.message : String(error)}`);
    }
}

// Build measurements describe the files the site actually serves. Catch a
// stale snapshot before deploy instead of displaying old numbers as current.
const metricsPath = 'site/data/build-metrics.json';
if (await Bun.file(metricsPath).exists() || await Bun.file('site/dist/data-wrapper.js').exists()) {
    try {
        const metrics = await Bun.file(metricsPath).json();
        const version = (await Bun.file('package.json').json()).version;
        const names = (await readdir('src/lib')).filter(name => name.endsWith('.ts')).sort();
        let lines = 0;
        const sourceHash = createHash('sha256');
        for (const name of names) {
            const source = await Bun.file(`src/lib/${name}`).text();
            lines += source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
            sourceHash.update(name).update('\0').update(source).update('\0');
        }
        if (metrics.version !== version || metrics.sourceLines !== lines || metrics.sourceSha256 !== sourceHash.digest('hex')) {
            errors.push('build measurements do not match the package version or source; run bun run report');
        }
        for (const [key, file] of [['esm', 'data-wrapper.js'], ['min', 'data-wrapper.min.js']] as const) {
            const bytes = Buffer.from(await Bun.file(`site/dist/${file}`).arrayBuffer());
            const actual = { raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).byteLength,
                sha256: createHash('sha256').update(bytes).digest('hex') };
            if (metrics[key]?.raw !== actual.raw || metrics[key]?.gzip !== actual.gzip || metrics[key]?.sha256 !== actual.sha256) {
                errors.push(`build measurements do not match site/dist/${file}; run bun run report`);
            }
        }
        const sizeView = await Bun.file('site/views/info/size.html').text();
        const format = (value: number) => new Intl.NumberFormat('en-US').format(value);
        for (const [name, value] of [['esmBytes', metrics.esm.raw], ['esmGzipBytes', metrics.esm.gzip],
            ['minBytes', metrics.min.raw], ['minGzipBytes', metrics.min.gzip]] as const) {
            if (!sizeView.includes(`export const ${name} = '${format(value)}';`)) {
                errors.push(`size display ${name} is stale; run bun run report`);
            }
        }
    } catch (error) {
        errors.push(`could not verify build measurements: ${error instanceof Error ? error.message : String(error)}`);
    }
}

// Once a pinned asset is committed, a later site check must not change or
// remove it. New snapshots are allowed; Git keeps the previous bytes reviewable.
const pinned = Bun.spawnSync(['git', 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'site/releases/']);
if (pinned.exitCode !== 0) {
    errors.push('could not inspect committed pinned releases with git');
} else {
    for (const path of pinned.stdout.toString().trim().split('\n').filter(Boolean)) {
        const original = Bun.spawnSync(['git', 'show', `HEAD:${path}`]);
        const current = Bun.file(path);
        if (original.exitCode !== 0 || !(await current.exists()) ||
            !Buffer.from(await current.arrayBuffer()).equals(original.stdout)) {
            errors.push(`pinned release changed or removed: ${path}`);
        }
    }
}

const privatePrefixes = [
    ".agents/",
    ".codex/",
    ".git/",
    "node_modules/",
    "scripts/",
    "src/",
    "tests/",
    "tickets/",
];

const privateNames = new Set([
    "bun.lock",
    "collab.md",
    "package.json",
    "tsconfig.json",
]);

for (const file of files) {
    if (privatePrefixes.some(prefix => file.startsWith(prefix)) || privateNames.has(file)) {
        errors.push(`public root contains private file: ${file}`);
    }
}

const exists = async (path: string): Promise<boolean> =>
    await Bun.file(`${root}/${path}`).exists()
    || await Bun.file(`${root}/${path}.html`).exists();

const normalize = (path: string): string => {
    const out: string[] = [];
    for (const part of path.split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") out.pop();
        else out.push(part);
    }
    return out.join("/");
};

const isExternal = (value: string): boolean =>
    /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(value)
    || /^(?:mailto|tel|data|blob|javascript):/i.test(value);

const localPath = (from: string, value: string): string | null => {
    const clean = value.trim().split("#")[0].split("?")[0];
    if (!clean || clean === "/" || clean.startsWith("#") || isExternal(clean)) return null;
    if (clean.startsWith("/")) return normalize(clean.slice(1));

    const base = from.split("/");
    base.pop();
    return normalize([...base, clean].join("/"));
};

const checkLocalReference = async (from: string, value: string, label: string) => {
    const path = localPath(from, value);
    if (path && !(await exists(path))) errors.push(`${from}: missing ${label} ${value}`);
};

const stripExamples = (text: string): string =>
    text
        .replace(/<script\b(?![^>]*\bsrc=)[\s\S]*?<\/script>/gi, "")
        .replace(/<pre\b[\s\S]*?<\/pre>/gi, "")
        .replace(/<code\b[\s\S]*?<\/code>/gi, "");

const htmlAttr = /(?<![$@*A-Za-z0-9_-])(?:src|href|action|poster)=("|')(.*?)\1/g;

for (const file of htmlFiles) {
    const text = stripExamples(await Bun.file(`${root}/${file}`).text());
    for (const match of text.matchAll(htmlAttr)) {
        await checkLocalReference(file, match[2], "reference");
    }
}

const cssUrl = /url\(([^)]+)\)/g;

for (const file of cssFiles) {
    const text = await Bun.file(`${root}/${file}`).text();
    for (const match of text.matchAll(cssUrl)) {
        const value = match[1].trim().replace(/^['"]|['"]$/g, "");
        await checkLocalReference(file, value, "css url");
    }
}

const manifestPath = "site.webmanifest";
if (await Bun.file(`${root}/${manifestPath}`).exists()) {
    const manifest = await Bun.file(`${root}/${manifestPath}`).json();
    for (const icon of manifest.icons ?? []) {
        if (typeof icon.src === "string") await checkLocalReference(manifestPath, icon.src, "manifest icon");
    }
}

const sitemapPath = "sitemap.xml";
if (await Bun.file(`${root}/${sitemapPath}`).exists()) {
    const sitemap = await Bun.file(`${root}/${sitemapPath}`).text();
    for (const match of sitemap.matchAll(/<loc>(.*?)<\/loc>/g)) {
        const loc = match[1].trim();
        if (!loc.startsWith(siteOrigin)) continue;
        await checkLocalReference(sitemapPath, loc.slice(siteOrigin.length) || "/", "sitemap route");
    }
}

if (errors.length) {
    console.error("Site deploy check failed:");
    for (const error of errors) console.error(`- ${error}`);
    process.exit(1);
}

console.log(
    `Site deploy check passed (${htmlFiles.length} HTML files, ${cssFiles.length} CSS files, ${files.length} total files).`,
);
