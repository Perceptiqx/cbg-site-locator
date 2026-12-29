/**
 * Build dated GW wells snapshot for AP+TG scoring (merge golden fixture stations).
 * Usage: node scripts/build-gw-wells-snapshot.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const FIX = path.join(WEB, 'test/golden/fixtures');
const OUT = path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json');

function key(s) {
  return `${(+s.lon).toFixed(4)},${(+s.lat).toFixed(4)},${s.name || ''}`;
}

const byKey = new Map();
for (const file of fs.readdirSync(FIX).filter(f => f.endsWith('.json') && f !== 'index.json')) {
  const fix = JSON.parse(fs.readFileSync(path.join(FIX, file), 'utf8'));
  for (const s of fix.live?.gw?.stations || []) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    const k = key(s);
    if (!byKey.has(k)) {
      byKey.set(k, {
        name: s.name,
        lat: s.lat,
        lon: s.lon,
        source: s.source,
        latest: s.latest,
        deepest: s.deepest,
        dry_est: s.dry_est,
        age_days: s.age_days,
        raw: s.raw,
        qc: s.qc,
        well_type: s.well_type,
        well_depth_m: s.well_depth_m,
        premonsoon_series: s.premonsoon_series,
      });
    }
  }
}

const out = {
  asOf: new Date().toISOString().slice(0, 10),
  source: 'Merged from golden fixtures / India-WRIS recording',
  stations: [...byKey.values()],
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
console.error(`Wrote ${out.stations.length} stations → ${OUT}`);