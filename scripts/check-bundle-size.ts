/**
 * Fails CI if the Mini App initial bundle exceeds the budget. Mini App
 * Store empirical limit is ~650 KB; we set a tighter budget of 250 KB
 * gzipped for app-like UX on low-end Android.
 *
 * Run: pnpm tsx scripts/check-bundle-size.ts
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const DIST = "apps/miniapp/dist/assets";
const BUDGET_GZIP_BYTES = 250 * 1024; // 250 KB
const HARD_CAP_GZIP_BYTES = 650 * 1024; // Mini App Store empirical reject line

if (!statSync(DIST, { throwIfNoEntry: false })) {
  console.error(`No dist found at ${DIST}. Run build first.`);
  process.exit(1);
}

const files = readdirSync(DIST).filter((f) => f.endsWith(".js"));

// Find the entry chunk(s) — Vite emits index-<hash>.js for entry
const entry = files.find((f) => f.startsWith("index-")) ?? files[0];
if (!entry) { console.error("No entry chunk found"); process.exit(1); }

let entryGzip = 0;
let totalGzip = 0;

for (const f of files) {
  const raw = readFileSync(join(DIST, f));
  const gz = gzipSync(raw).length;
  totalGzip += gz;
  if (f === entry) entryGzip = gz;
  console.log(`  ${f.padEnd(50)} ${gz.toString().padStart(7)} bytes gz`);
}

console.log(`\nEntry: ${entryGzip} bytes gz (budget: ${BUDGET_GZIP_BYTES})`);
console.log(`Total JS: ${totalGzip} bytes gz (hard cap: ${HARD_CAP_GZIP_BYTES})`);

if (entryGzip > BUDGET_GZIP_BYTES) {
  console.error(`\n❌ Entry exceeds soft budget (${BUDGET_GZIP_BYTES})`);
  process.exit(1);
}
if (totalGzip > HARD_CAP_GZIP_BYTES) {
  console.error(`\n❌ Total exceeds Mini App Store hard cap (${HARD_CAP_GZIP_BYTES})`);
  process.exit(1);
}
console.log("\n✅ Bundle size OK");
