/**
 * Load a recorded golden fixture and return { live, analysis } for evaluateSite.
 * CI must use fixtures only — never call live APIs.
 * Attaches Napier H3 tiles from webapp/public/data/napier so Prompt B sign-up share is scored.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachNapierGrid } from './load-napier-grid.js';
import { gwFromSnapshot } from '../../src/lib/gw-wells-snapshot.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, 'fixtures');

export function fixturePath(id) {
  return path.join(FIXTURES, `${id}.json`);
}

export function loadFixture(id, opts = {}) {
  const p = fixturePath(id);
  if (!fs.existsSync(p)) throw new Error(`Missing golden fixture ${p} — run npm run golden:record`);
  const fix = JSON.parse(fs.readFileSync(p, 'utf8'));
  const analysis = { ...(fix.analysis || { pt: [fix.lon, fix.lat] }) };
  // Normalise shapes competition.js expects (arrays, not counts).
  if (!Array.isArray(analysis.cascadePlants)) analysis.cascadePlants = [];
  if (!Array.isArray(analysis.plants75)) analysis.plants75 = [];
  if (!Array.isArray(analysis.cascadeOutlets)) analysis.cascadeOutlets = [];
  if (!Array.isArray(analysis.gaOptions)) analysis.gaOptions = analysis.gaOptions ? [analysis.gaOptions].flat() : [];
  const live = { ...(fix.live || {}) };
  if (opts.attachNapier !== false) {
    attachNapierGrid(live, analysis, { radius: opts.radius || 25, napierLossPct: 10, signUpCapPct: 15, tpd: opts.tpd || 15, days: opts.days || 330 });
  }
  const ob = live.openBuildings || live.buildings?.nearest || live.buildings?.openBuildings;
  if (ob?.length) {
    live.openBuildings = ob;
    live.buildings = { ready: true, openBuildings: ob };
  } else if (live.err?.buildings == null) {
    live.buildings = { ready: true, openBuildings: [] };
    live.openBuildings = [];
  }
  if (!live.gwWellsSnap?.fromSnapshot) {
    if (live.gw?.stations?.length) {
      live.gwWellsSnap = { fromSnapshot: true, stations: live.gw.stations, asOf: fix.recordedAt?.slice(0, 10) || null };
      live.gw = { ...live.gw, fromSnapshot: true };
    } else {
      const snapPath = path.join(HERE, '../../public/data/snapshots/gw_wells_ap_tg.json');
      if (fs.existsSync(snapPath)) {
        const pack = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
        const snap = gwFromSnapshot(analysis.pt || [fix.lon, fix.lat], pack);
        live.gwWellsSnap = { ...snap, fromSnapshot: true, asOf: pack.asOf };
        live.gw = { ...(live.gw || {}), stations: snap.stations, fromSnapshot: true, category: live.gw?.category || live.gwCategory };
      }
    }
  }
  return {
    id: fix.id,
    lat: fix.lat,
    lon: fix.lon,
    label: fix.label,
    live,
    analysis,
    recordedAt: fix.recordedAt,
  };
}

export function listFixtureIds() {
  const index = path.join(FIXTURES, 'index.json');
  if (fs.existsSync(index)) {
    return JSON.parse(fs.readFileSync(index, 'utf8')).pins.map(p => p.id);
  }
  return fs.readdirSync(FIXTURES).filter(f => f.endsWith('.json') && f !== 'index.json').map(f => f.replace(/\.json$/, ''));
}

/** Power source label for CI table. */
export function powerSourceLabel(lead, osm) {
  if (!lead) return 'unresolved';
  const src = String(lead.source || '');
  if (/APIIC|APTRANSCO|APCPDCL|APSPDCL|APEPDCL/i.test(src)) return 'APIIC';
  if (/Curated list|TGTRANSCO|TGSPDCL|TGNPDCL/i.test(src)) return 'TGTRANSCO seed';
  if (lead.voltage_inferred) return 'inferred';
  if (/OpenStreetMap/i.test(src) || osm?.substations?.some(s => s.name === lead.name)) return 'OSM tagged';
  return lead.voltage_inferred ? 'inferred' : 'OSM tagged';
}

/** Water match label for CI table. */
export function waterMatchLabel(cat) {
  if (!cat?.category) return 'unresolved';
  if (cat.match === 'annexure' || cat.match === 'alias') return 'annexure';
  if (cat.match === 'default' || cat.listed === false) return 'default';
  return cat.from_static ? 'annexure' : 'live';
}
