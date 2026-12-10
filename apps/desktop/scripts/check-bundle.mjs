import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const assetsDir = path.resolve(process.cwd(), 'dist/assets');
const budgets = [
  { label: 'main renderer', pattern: /^index-.*\.js$/, maxGzipKb: 120 },
  { label: 'Nexus Map (lazy)', pattern: /^NexusMapView-.*\.js$/, maxGzipKb: 320 },
];

if (!fs.existsSync(assetsDir)) {
  console.error(`[bundle] ${assetsDir} not found; run "vite build" first.`);
  process.exit(1);
}

const files = fs.readdirSync(assetsDir);
let failed = false;

for (const budget of budgets) {
  const match = files.find((file) => budget.pattern.test(file));
  if (!match) {
    console.error(`[bundle] missing ${budget.label} chunk (${budget.pattern}).`);
    failed = true;
    continue;
  }
  const gzipKb = zlib.gzipSync(fs.readFileSync(path.join(assetsDir, match))).length / 1024;
  const ok = gzipKb <= budget.maxGzipKb;
  console.log(
    `[bundle] ${budget.label}: ${gzipKb.toFixed(1)} KB gzip (budget ${budget.maxGzipKb} KB) ${ok ? 'ok' : 'EXCEEDED'}`
  );
  if (!ok) failed = true;
}

process.exit(failed ? 1 : 0);
