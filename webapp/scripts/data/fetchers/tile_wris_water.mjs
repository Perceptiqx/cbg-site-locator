#!/usr/bin/env node
/**
 * Model 8.6 §4 — Harvest India-WRIS canals into dated 0.25° water tiles.
 * Retry with exponential backoff. Never called from request-time handlers —
 * /api/flood and wris-water.js read committed tiles only.
 *
 *   node scripts/data/fetchers/tile_wris_water.mjs [--force]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import WRIS_CA from '../../../api/_lib/wris-ca.js';
import { tileXY } from '../../../api/_lib/tiles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WATER_DIR = path.resolve(__dirname, '../../../public/data/snapshots/tiles/water');
const META = path.resolve(__dirname, '../../../public/data/snapshots/wris_water.json');
const WRIS_URLS = [
  'https://indiawris.gov.in/wris/api/canals',
  'https://indiawris.gov.in/Dataset/Canal',
];

function gunzipJson(file) {
  const buf = fs.readFileSync(file);
  const text = buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
  return JSON.parse(text);
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function fetchOnce(url, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const req = https.get(url, { ca: WRIS_CA, timeout: timeoutMs, headers: { accept: 'application/json' } }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 400) return resolve({ ok: false, error: `HTTP ${res.statusCode}`, url });
          // HTML login / error pages are not usable.
          if (/^\s*</.test(text)) return resolve({ ok: false, error: 'HTML response', url });
          resolve({ ok: true, data: JSON.parse(text), url });
        } catch (e) { resolve({ ok: false, error: e.message, url }); }
      });
    });
    req.on('error', e => resolve({ ok: false, error: e.message, url }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout', url }); });
  });
}

/** Retry with exponential backoff across WRIS URL candidates. */
async function fetchWrisWithBackoff({ attempts = 5, baseMs = 2000 } = {}) {
  const errors = [];
  for (let i = 0; i < attempts; i++) {
    for (const url of WRIS_URLS) {
      const r = await fetchOnce(url, 15000 + i * 5000);
      if (r.ok) return { ...r, attempts: i + 1, errors };
      errors.push(`${url}: ${r.error}`);
    }
    const wait = Math.min(60000, baseMs * (2 ** i));
    console.warn(`WRIS attempt ${i + 1}/${attempts} failed; backoff ${wait} ms`);
    await sleep(wait);
  }
  return { ok: false, error: errors.slice(-6).join('; '), attempts, errors };
}

function tagFeature(f) {
  const p = { ...(f.properties || {}) };
  const kind = p.waterway || p.water || p.kind || '';
  const tank = /^(reservoir|basin|pond|tank|lake)$/i.test(kind) || !!p.impounded;
  const canal = /^(canal|irrigation)$/i.test(kind) || /wris/i.test(String(p.id || p.source || ''));
  p.flood_tank = tank;
  p.canal_command = canal;
  p.fom_water = canal || tank;
  p.step = p.step || 'snapshot';
  p.source = p.source || (String(p.id || p.osm_id || '').startsWith('wris') ? 'India-WRIS' : 'OSM water tile');
  return { ...f, properties: p };
}

function wrisFeatures(data) {
  const rows = Array.isArray(data) ? data
    : Array.isArray(data?.features) ? data.features
      : Array.isArray(data?.data) ? data.data
        : Array.isArray(data?.canals) ? data.canals
          : [];
  const out = [];
  for (const row of rows) {
    const geom = row.geometry || row.geom || null;
    let lon = row.lon ?? row.longitude ?? row.x ?? row.properties?.lon;
    let lat = row.lat ?? row.latitude ?? row.y ?? row.properties?.lat;
    if (geom?.type === 'Point' && Array.isArray(geom.coordinates)) {
      [lon, lat] = geom.coordinates;
    } else if (geom?.type === 'LineString' && geom.coordinates?.length) {
      const mid = geom.coordinates[Math.floor(geom.coordinates.length / 2)];
      [lon, lat] = mid;
    } else if (geom?.type === 'MultiLineString' && geom.coordinates?.[0]?.length) {
      const line = geom.coordinates[0];
      [lon, lat] = line[Math.floor(line.length / 2)];
    }
    if (!Number.isFinite(+lon) || !Number.isFinite(+lat)) continue;
    out.push({
      type: 'Feature',
      geometry: geom?.type ? geom : { type: 'Point', coordinates: [+lon, +lat] },
      properties: {
        id: `wris:${row.id || row.canal_id || row.name || `${lon},${lat}`}`,
        name: row.name || row.canal_name || row.properties?.name || 'WRIS canal',
        waterway: 'canal',
        kind: 'canal',
        canal_command: true,
        fom_water: true,
        flood_tank: false,
        source: 'India-WRIS',
        step: 'snapshot',
        asOf: new Date().toISOString().slice(0, 10),
      },
    });
  }
  return out;
}

function upsertWrisIntoTiles(features, meta) {
  const byTile = new Map();
  for (const f of features) {
    const c = f.geometry?.type === 'Point' ? f.geometry.coordinates
      : f.geometry?.coordinates?.[0] && typeof f.geometry.coordinates[0][0] === 'number'
        ? f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)]
        : f.geometry?.coordinates?.[0]?.[0];
    if (!c || !Number.isFinite(c[0])) continue;
    const key = tileXY(c[0], c[1]).join('_');
    if (!byTile.has(key)) byTile.set(key, []);
    byTile.get(key).push(f);
  }
  fs.mkdirSync(WATER_DIR, { recursive: true });
  let added = 0;
  for (const [key, feats] of byTile) {
    const file = path.join(WATER_DIR, `${key}.json.gz`);
    let j = {
      type: 'FeatureCollection', tile: key, layer: 'water',
      asOf: meta.asOf, source: meta.source, sourceUrl: meta.sourceUrl,
      step: 'snapshot', features: [],
    };
    if (fs.existsSync(file)) {
      try { j = gunzipJson(file); } catch { /* */ }
    }
    const existingIds = new Set((j.features || []).map(f => f.properties?.id).filter(Boolean));
    for (const f of feats) {
      if (existingIds.has(f.properties.id)) continue;
      j.features.push(f);
      existingIds.add(f.properties.id);
      added += 1;
    }
    j.asOf = meta.asOf;
    j.wris = 'snapshot';
    j.step = 'snapshot';
    j.source = meta.source;
    fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(j)));
  }
  return { tilesTouched: byTile.size, wrisFeaturesAdded: added };
}

async function main() {
  if (!fs.existsSync(WATER_DIR)) {
    console.error('No tiles/water — run tile_osm_infra.mjs first');
    process.exit(1);
  }

  const wris = await fetchWrisWithBackoff();
  const snapshotDate = new Date().toISOString().slice(0, 10);
  const metaBase = {
    asOf: new Date().toISOString(),
    snapshotDate,
    sourceUrl: 'https://indiawris.gov.in/',
    step: 'snapshot',
  };

  let wrisAdded = 0, tilesTouched = 0;
  if (wris.ok) {
    const feats = wrisFeatures(wris.data);
    const meta = {
      ...metaBase,
      source: `India-WRIS canals ${snapshotDate} + OSM water tiles`,
    };
    const up = upsertWrisIntoTiles(feats, meta);
    wrisAdded = up.wrisFeaturesAdded;
    tilesTouched = up.tilesTouched;
  }

  // Always refresh OSM feature flags so canal_command / flood_tank stay current.
  const files = fs.readdirSync(WATER_DIR).filter(f => f.endsWith('.json.gz'));
  let tagged = 0;
  for (const file of files) {
    const j = gunzipJson(path.join(WATER_DIR, file));
    j.features = (j.features || []).map(tagFeature);
    j.step = 'snapshot';
    j.wris = wris.ok ? 'snapshot' : 'osm_fallback';
    if (wris.ok) {
      j.source = `India-WRIS canals ${snapshotDate} + OSM water tiles`;
      j.asOf = metaBase.asOf;
    }
    fs.writeFileSync(path.join(WATER_DIR, file), zlib.gzipSync(JSON.stringify(j)));
    tagged += j.features.length;
  }

  const meta = {
    ...metaBase,
    source: wris.ok
      ? `India-WRIS canals ${snapshotDate} + OSM water tiles`
      : 'OSM water tiles (India-WRIS unreachable after retries; fallback)',
    wrisStatus: wris.ok ? 'snapshot' : `fallback:${wris.error || 'error'}`,
    wrisAttempts: wris.attempts,
    tiles: files.length,
    tilesTouched,
    featuresTagged: tagged,
    wrisFeaturesAdded: wrisAdded,
    notes: [
      'Dated WRIS canal harvest at Action time only — never live at request',
      'flood_tank / canal_command / fom_water flags set on each feature',
      wris.ok ? 'WRIS canals merged into water tiles' : 'WRIS API unavailable — OSM canals used for command/FOM priors',
    ],
  };
  fs.writeFileSync(META, `${JSON.stringify(meta, null, 1)}\n`);
  console.log(JSON.stringify(meta, null, 2));
  if (!wris.ok) process.exitCode = 0; // OSM fallback is acceptable; Action still commits tagged tiles
}

main().catch(e => { console.error(e); process.exit(1); });
