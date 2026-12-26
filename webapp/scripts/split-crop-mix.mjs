/**
 * Split crop_mix_ap_tg.json into core + per-district row files (<= ~100 KB each).
 * Usage: node scripts/split-crop-mix.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const SRC = path.join(WEB, 'public/data/crop_mix_ap_tg.json');
const DIR = path.join(WEB, 'public/data/crop_mix');

function districtKey(state, district) {
  const st = /telangana/i.test(state || '') ? 'tg' : 'ap';
  const d = String(district || 'unknown').toLowerCase().replace(/\s+/g, '_').replace(/[^\w]/g, '');
  return `${st}_${d}`;
}

const all = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const { rows, ...core } = all;
const by = new Map();
for (const r of rows || []) {
  const k = districtKey(r.state, r.district);
  if (!by.has(k)) by.set(k, []);
  by.get(k).push(r);
}
fs.mkdirSync(path.join(DIR, 'districts'), { recursive: true });
const districts = [];
for (const [key, drows] of by.entries()) {
  const file = `districts/${key}.json`;
  fs.writeFileSync(path.join(DIR, file), JSON.stringify({ key, rows: drows }));
  districts.push({ key, file, rows: drows.length, bytes: fs.statSync(path.join(DIR, file)).size });
}
fs.writeFileSync(path.join(DIR, 'core.json'), JSON.stringify(core));
fs.writeFileSync(path.join(DIR, 'manifest.json'), JSON.stringify({ asOf: core.asOf || new Date().toISOString().slice(0, 10), districts }, null, 2));
console.error(`Split ${rows.length} rows into ${districts.length} districts under ${DIR}`);