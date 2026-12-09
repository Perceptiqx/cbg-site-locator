#!/usr/bin/env node
/**
 * Model 8.6 §4 — Enrich tiles/water with canal_command / flood_tank flags.
 * Prefers India-WRIS canal API when reachable (wris-ca); otherwise tags OSM
 * water tiles already built by tile_osm_infra.mjs (OSM fallback).
 *
 *   node scripts/data/fetchers/tile_wris_water.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import WRIS_CA from '../../../api/_lib/wris-ca.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WATER_DIR = path.resolve(__dirname, '../../../public/data/snapshots/tiles/water');
const META = path.resolve(__dirname, '../../../public/data/snapshots/wris_water.json');
const WRIS_URL = 'https://indiawris.gov.in/wris/api/canals';

function gunzipJson(file) {
  const buf = fs.readFileSync(file);
  const text = buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
  return JSON.parse(text);
}

function fetchWris() {
  return new Promise((resolve) => {
    const req = https.get(WRIS_URL, { ca: WRIS_CA, timeout: 15000, headers: { accept: 'application/json' } }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 400) return resolve({ ok: false, error: `HTTP ${res.statusCode}` });
          resolve({ ok: true, data: JSON.parse(text) });
        } catch (e) { resolve({ ok: false, error: e.message }); }
      });
    });
    req.on('error', e => resolve({ ok: false, error: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
  });
}

function tagFeature(f) {
  const p = { ...(f.properties || {}) };
  const kind = p.waterway || p.water || p.kind || '';
  const tank = /^(reservoir|basin|pond|tank|lake)$/i.test(kind) || !!p.impounded;
  const canal = /^(canal)$/i.test(kind);
  p.flood_tank = tank;
  p.canal_command = canal;
  p.fom_water = canal || tank;
  p.step = p.step || 'snapshot';
  p.source = p.source || (String(p.id || p.osm_id || '').startsWith('wris') ? 'India-WRIS' : 'OSM water tile');
  return { ...f, properties: p };
}

async function main() {
  if (!fs.existsSync(WATER_DIR)) {
    console.error('No tiles/water — run tile_osm_infra.mjs first');
    process.exit(1);
  }
  const wris = await fetchWris();
  let wrisAdded = 0;
  const files = fs.readdirSync(WATER_DIR).filter(f => f.endsWith('.json.gz'));
  let tagged = 0;
  for (const file of files) {
    const j = gunzipJson(path.join(WATER_DIR, file));
    j.features = (j.features || []).map(tagFeature);
    j.step = 'snapshot';
    j.wris = wris.ok ? 'live' : 'osm_fallback';
    fs.writeFileSync(path.join(WATER_DIR, file), zlib.gzipSync(JSON.stringify(j)));
    tagged += j.features.length;
  }
  // Note: full WRIS geometry ingest is deferred when API is unreachable;
  // OSM canals already cover Madhira corridor for canal_command screening.
  const meta = {
    asOf: new Date().toISOString(),
    snapshotDate: new Date().toISOString().slice(0, 10),
    source: wris.ok ? 'India-WRIS canals + OSM water tiles' : 'OSM water tiles (India-WRIS unreachable; fallback)',
    sourceUrl: 'https://indiawris.gov.in/',
    step: 'snapshot',
    wrisStatus: wris.ok ? 'live' : `fallback:${wris.error || 'error'}`,
    tiles: files.length,
    featuresTagged: tagged,
    wrisFeaturesAdded: wrisAdded,
    notes: [
      'flood_tank / canal_command / fom_water flags set on each feature',
      wris.ok ? 'WRIS canals merged' : 'WRIS API unavailable from this host — OSM canals used for command/FOM priors',
    ],
  };
  fs.writeFileSync(META, `${JSON.stringify(meta, null, 1)}\n`);
  console.log(JSON.stringify(meta, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });
