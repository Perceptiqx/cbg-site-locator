/**
 * CI: committed Open Buildings bitmap index + tile files must be consistent.
 * Fails if index is legacy radiusKm format, requiredTileCount mismatch, or present tile missing on disk.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(HERE, '../public/data/grids/buildings');
const INDEX_PATH = path.join(DIR, 'index.json');

function fail(msg) {
  console.error(`verify-buildings-index: ${msg}`);
  process.exit(1);
}

if (!fs.existsSync(INDEX_PATH)) fail('missing index.json');

const index = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));

if (index.format !== 'bitmap50-dual-layer') {
  fail(`index.format must be bitmap50-dual-layer (got ${index.format ?? 'undefined'}; legacy radiusKm index is not deployable)`);
}
if (index.radiusKm != null && index.requiredTileCount == null) {
  fail('legacy index (radiusKm without requiredTileCount) — run build-open-buildings-bitmap.mjs and commit tiles');
}

const tiles = index.tiles || [];
if (!Array.isArray(tiles) || tiles.length === 0) fail('index.tiles empty');

const required = index.requiredTileCount;
if (required == null || !Number.isFinite(required)) fail('requiredTileCount missing');
if (tiles.length !== required) {
  fail(`tiles.length ${tiles.length} !== requiredTileCount ${required}`);
}

let presentMissing = 0;
const missingIds = [];
for (const t of tiles) {
  const status = t.status ?? (t.file ? 'present' : 'empty');
  if (status !== 'present') continue;
  const file = t.file || `${t.id}.json`;
  const p = path.join(DIR, file);
  if (!fs.existsSync(p)) {
    presentMissing++;
    if (missingIds.length < 8) missingIds.push(t.id);
  }
}

if (presentMissing) {
  fail(`${presentMissing} tile(s) marked present missing files (e.g. ${missingIds.join(', ')})`);
}

const onDisk = fs.readdirSync(DIR).filter((f) => f.endsWith('.json') && f !== 'index.json');
const indexedPresentFiles = new Set(
  tiles.filter((t) => (t.status ?? (t.file ? 'present' : 'empty')) === 'present').map((t) => t.file || `${t.id}.json`),
);
const orphan = onDisk.filter((f) => !indexedPresentFiles.has(f));
if (orphan.length) {
  fail(`${orphan.length} json file(s) on disk not listed as present in index (e.g. ${orphan.slice(0, 5).join(', ')})`);
}

console.log(JSON.stringify({
  ok: true,
  format: index.format,
  requiredTileCount: required,
  presentFiles: indexedPresentFiles.size,
  emptyTiles: tiles.filter((t) => (t.status ?? 'empty') === 'empty').length,
  onDiskJson: onDisk.length,
}, null, 2));