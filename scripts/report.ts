import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

const files = {
  esm: new URL("../dist/data-wrapper.js", import.meta.url),
  min: new URL("../dist/data-wrapper.min.js", import.meta.url),
};

const sizeView = new URL("../site/views/info/size.html", import.meta.url);
const metricsFile = new URL("../site/data/build-metrics.json", import.meta.url);
const sourceDir = new URL("../src/lib/", import.meta.url);

type ArtifactSize = {
  raw: number;
  gzip: number;
  sha256: string;
};

const measure = (url: URL): ArtifactSize => {
  const bytes = readFileSync(url);
  return {
    raw: bytes.byteLength,
    gzip: gzipSync(bytes, { level: 9 }).byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
};

const formatBytes = (bytes: number): string =>
  new Intl.NumberFormat("en-US").format(bytes);

const sourceFiles = readdirSync(sourceDir).filter(name => name.endsWith('.ts')).sort();
const sourceHash = createHash('sha256');
let sourceLines = 0;
for (const name of sourceFiles) {
  const source = readFileSync(new URL(name, sourceDir), 'utf8');
  sourceLines += source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
  sourceHash.update(name).update('\0').update(source).update('\0');
}

const report = {
  version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version as string,
  sourceLines,
  sourceSha256: sourceHash.digest('hex'),
  esm: measure(files.esm),
  min: measure(files.min),
};

// Size targets, not hard budgets: they exist to catch bloat, not to block a
// tiny overage. Within GRACE of the target the report warns; past it, fails.
const TARGETS = {
  esmRaw: 30_000,
  minRaw: 17_000,
  minGzip: 7_000,
};
const GRACE = 0.1;

const targets = [
  { label: "ESM raw", limit: TARGETS.esmRaw, value: report.esm.raw },
  { label: "IIFE min raw", limit: TARGETS.minRaw, value: report.min.raw },
  { label: "IIFE min gzip", limit: TARGETS.minGzip, value: report.min.gzip },
];

// Target usage feeds the size view's meters: a style string for the fill's
// --pct custom property, and a matching text label.
const pct = (value: number, limit: number): number =>
  Math.round((value / limit) * 100);
const fill = (value: number, limit: number): number => Math.min(100, pct(value, limit));

const scriptBlock = `<script type="module" data-module="@info/size">
    export const esmBytes = '${formatBytes(report.esm.raw)}';
    export const esmGzipBytes = '${formatBytes(report.esm.gzip)}';
    export const minBytes = '${formatBytes(report.min.raw)}';
    export const minGzipBytes = '${formatBytes(report.min.gzip)}';
    export const esmRawTarget = '--pct: ${fill(report.esm.raw, TARGETS.esmRaw)}%';
    export const esmRawPct = '${pct(report.esm.raw, TARGETS.esmRaw)}% of target';
    export const minRawTarget = '--pct: ${fill(report.min.raw, TARGETS.minRaw)}%';
    export const minRawPct = '${pct(report.min.raw, TARGETS.minRaw)}% of target';
    export const minGzipTarget = '--pct: ${fill(report.min.gzip, TARGETS.minGzip)}%';
    export const minGzipPct = '${pct(report.min.gzip, TARGETS.minGzip)}% of target';
</script>`;

const source = readFileSync(sizeView, "utf8");
const moduleBlockPattern =
  /<script type="module" data-module="@info\/size">[\s\S]*?<\/script>/;

if (!moduleBlockPattern.test(source)) {
  throw new Error("Could not find @info/size module block to update.");
}

const next = source.replace(moduleBlockPattern, scriptBlock);

writeFileSync(sizeView, next);
writeFileSync(metricsFile, `${JSON.stringify(report, null, 2)}\n`);

const rows = [
  ["dist/data-wrapper.js", formatBytes(report.esm.raw), formatBytes(report.esm.gzip)],
  ["dist/data-wrapper.min.js", formatBytes(report.min.raw), formatBytes(report.min.gzip)],
];

const width = Math.max(...rows.map(([name]) => name.length));

console.log("data-wrapper size report\n");
console.log(`${"Artifact".padEnd(width)}  Raw bytes  Gzip bytes`);
for (const [name, raw, gzip] of rows) {
  console.log(`${name.padEnd(width)}  ${raw.padStart(9)}  ${gzip.padStart(10)}`);
}

console.log("\nTarget");
let failed = false;
for (const target of targets) {
  const over = target.value - target.limit;
  const status = over <= 0 ? "PASS" : over <= target.limit * GRACE ? "OVER" : "FAIL";
  failed ||= status === "FAIL";
  console.log(
    `${status} ${target.label}: ${formatBytes(target.value)} vs target ${formatBytes(
      target.limit,
    )}${status === "OVER" ? " (within grace — trim when convenient)" : ""}`,
  );
}

console.log("\nUpdated site/views/info/size.html and site/data/build-metrics.json");

if (failed) {
  process.exitCode = 1;
}
