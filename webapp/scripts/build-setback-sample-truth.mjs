/**
 * Nearest raw Open Buildings point (conf>=0.75) per seeded sample pin.
 * Truth distance = haversine to building lat/lon (not bitmap).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE = path.join(HERE, '../test/data/setback-sample-1540.json');
const OUT = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const PREFIX = 'https://storage.googleapis.com/open-buildings-data/v3/points_s2_level_4_gzip/';
const TOKENS = ['3a3', '3a5', '3bb', '3bd'];
const MIN_CONF = 0.75;
const MAX_M = 500;

function haversineM(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const [lon1, lat1] = a, [lon2, lat2] = b;
  const dLat = (lat2 - lat1) * toR, dLon = (lon2 - lon1) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function bucketKey(lon, lat) {
  return `${Math.floor(lon * 10)}_${Math.floor(lat * 10)}`;
}

function main() {
  return run();
}

async function run() {
  const { points } = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
  const buckets = new Map();
  for (const p of points) {
    for (const dk of [-1, 0, 1]) {
      for (const dl of [-1, 0, 1]) {
        const kk = `${Math.floor(p.lon * 10) + dl}_${Math.floor(p.lat * 10) + dk}`;
        if (!buckets.has(kk)) buckets.set(kk, []);
        if (!buckets.get(kk).includes(p)) buckets.get(kk).push(p);
      }
    }
  }
  const best = new Map(points.map(p => [p.id, { id: p.id, lon: p.lon, lat: p.lat, rawM: null }]));

  for (const token of TOKENS) {
    console.error(`Truth stream ${token}…`);
    const url = `${PREFIX}${token}_buildings.csv.gz`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${token} ${res.status}`);
    const rl = readline.createInterface({
      input: Readable.fromWeb(res.body).pipe(zlib.createGunzip()),
      crlfDelay: Infinity,
    });
    let n = 0, iLat = 0, iLon = 1, iConf = 3, hit = 0;
    for await (const line of rl) {
      if (!n++) {
        const h = line.split(',').map(s => s.trim().toLowerCase());
        iLat = h.indexOf('latitude'); iLon = h.indexOf('longitude'); iConf = h.indexOf('confidence');
        continue;
      }
      const cols = line.split(',');
      const lat = +cols[iLat], lon = +cols[iLon], conf = +cols[iConf];
      if (!Number.isFinite(lat) || conf < MIN_CONF) continue;
      const cand = buckets.get(bucketKey(lon, lat));
      if (!cand?.length) continue;
      for (const p of cand) {
        const m = haversineM([p.lon, p.lat], [lon, lat]);
        if (m > MAX_M) continue;
        const row = best.get(p.id);
        if (row.rawM == null || m < row.rawM) {
          row.rawM = m;
          row.building = { lon, lat, conf };
        }
      }
      if (++hit % 2_000_000 === 0) console.error(`  ${token} hits ${hit}`);
    }
  }

  const rows = [...best.values()].map(r => ({
    ...r,
    hasBuildingWithin300m: r.rawM != null && r.rawM <= 300,
  }));
  const within300 = rows.filter(r => r.hasBuildingWithin300m).length;
  fs.writeFileSync(OUT, JSON.stringify({
    builtAt: new Date().toISOString(),
    label: 'Raw Open Buildings nearest point per sample (conf>=0.75)',
    within300m: within300,
    rows,
  }, null, 2));
  console.error(`Wrote ${OUT} within300m=${within300}`);
}

main().catch(e => { console.error(e); process.exit(1); });