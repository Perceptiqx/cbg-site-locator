#!/usr/bin/env node
/**
 * Power distance before/after table: same captured live/replay data, catalog null vs loaded.
 * Writes markdown path from argv[2] or stdout JSON.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { buildApiReplayLiveBag } from '../test/helpers/golden-eval-api-replay.mjs';
import { setSubstationsCatalog, resetSubstationsCatalogForTests } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData } from '../src/gw-category.js';
import { snapshotAssessment } from '../test/helpers/golden-parity-expect.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const REPLAY = path.join(HERE, '../test/golden/fixtures/api-replay');
const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
setGwCategoryData(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8')),
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8')),
);

const GOLDEN = JSON.parse(fs.readFileSync(path.join(HERE, '../test/golden/fixtures/index.json'), 'utf8')).pins;
const REPLAY_ID = { Guntur: 'Guntur_centre' };
const HOLDOUTS = [
  { id: 'vijayawada-centre', replayId: 'vijayawada-centre', lat: 16.5062, lon: 80.648, data: 'preview api-replay (live capture)' },
  { id: 'warangal-centre', replayId: 'warangal-centre', lat: 17.9784, lon: 79.5941, data: 'preview api-replay (live capture)' },
  { id: 'tirupati-centre', replayId: 'tirupati-centre', lat: 13.6288, lon: 79.4192, data: 'preview api-replay (live capture)' },
  { id: 'H01', replayId: 'H01', lat: 15.912, lon: 79.62, data: 'preview api-replay (live capture)' },
  { id: 'H03', replayId: 'H03', lat: 18.95, lon: 78.1, data: 'preview api-replay (live capture)' },
  { id: 'H04', replayId: 'H04', lat: 17.55, lon: 81.2, data: 'preview api-replay (live capture)' },
  { id: 'H05', replayId: 'H05', lat: 16.1, lon: 77.9, data: 'preview api-replay (live capture)' },
  { id: 'H06', replayId: 'H06', lat: 19.2, lon: 79.8, data: 'preview api-replay (live capture)' },
  { id: 'H07', replayId: 'H07', lat: 13.1, lon: 78.6, data: 'preview api-replay (live capture)' },
  { id: 'H08', replayId: 'H08', lat: 17.208, lon: 79.017, data: 'preview api-replay (live capture)' },
  { id: 'H09', replayId: 'H09', lat: 15.4, lon: 80.1, data: 'preview api-replay (live capture)' },
  { id: 'H10', replayId: 'H10', lat: 14.224, lon: 79.37, data: 'preview api-replay (live capture)' },
  { id: 'H11', replayId: 'H11', lat: 17.90395, lon: 80.132822, data: 'preview api-replay (live capture)' },
];
const GOLDEN_SITES = GOLDEN.filter((p) => p.id !== 'Guntur').map((p) => ({
  id: p.id,
  replayId: REPLAY_ID[p.id] || p.id,
}));
const siteMap = new Map();
for (const p of GOLDEN_SITES) siteMap.set(p.id, { ...p, data: null });
for (const p of HOLDOUTS) siteMap.set(p.id, p);
const SITES = [...siteMap.values()];

function replayDataLabel(replayId) {
  const raw = JSON.parse(fs.readFileSync(path.join(REPLAY, `${replayId}.json`), 'utf8'));
  if (raw.source === 'golden-fixture-synth') return 'golden fixture synth api-replay';
  if (raw.previewOrigin) return 'preview api-replay (live capture)';
  return 'golden fixture + api-replay';
}

function setCatalog(loaded) {
  if (loaded) { setSubstationsCatalog(SS); setSS(SS); }
  else { resetSubstationsCatalogForTests(); setSS(null); }
}

function evalRow(live, analysis) {
  const rawInputs = { tpd: 15, scoringModel: '9.3.1' };
  if (Number.isFinite(live.landcoverAtPin?.class)) rawInputs.pinLandClass = live.landcoverAtPin.class;
  const A = evaluateSite(rawInputs, live, analysis, null, {});
  const snap = snapshotAssessment(A);
  const power100 = Math.round((A.score.parts.power?.v ?? 0) * 100);
  const powerUnknown = A.score.parts.power?.status === 'unknown' || A.estimate?.power?.blockStrong;
  const ep = A.estimate?.power || {};
  const lead = ep.lead;
  const leadD = lead?.d ?? ep.routeKm;
  const subName = lead?.name || ep.option?.name || '—';
  const subKv = lead?.voltageKv ?? ep.option?.kv ?? ep.catalogLead?.voltageKv ?? null;
  return {
    score: snap.score,
    verdict: snap.verdict || A.decision?.feasibility?.outcome,
    power: power100,
    powerUnknown,
    km: leadD != null ? +leadD.toFixed(2) : null,
    straightKm: lead?.straightKm ?? ep.option?.straightKm ?? ep.catalogLead?.straightKm ?? null,
    subName,
    subKv,
  };
}

async function siteRow(site) {
  const rid = site.replayId || site.id;
  if (!fs.existsSync(path.join(REPLAY, `${rid}.json`))) {
    return { id: site.id, error: 'missing api-replay — run record-api-replay-coords.mjs', dataSource: site.data || '—' };
  }
  const dataSource = site.data || replayDataLabel(rid);
  const { live, analysis } = await buildApiReplayLiveBag(rid);
  setCatalog(false);
  const now = evalRow(live, analysis);
  setCatalog(true);
  const road = evalRow(live, analysis);
  setCatalog(false);
  const scoreDelta = (road.score ?? 0) - (now.score ?? 0);
  const verdictChange = now.verdict !== road.verdict;
  const powerDelta = road.power - now.power;
  return {
    id: site.id,
    dataSource,
    scoreNow: now.score,
    scoreRoad: road.score,
    powerNow: now.power,
    powerRoad: road.power,
    kmNow: now.km,
    kmRoad: road.km,
    subNow: now.subName,
    subRoad: road.subName,
    kvNow: now.subKv,
    kvRoad: road.subKv,
    straightKm: now.straightKm,
    verdictNow: now.verdict,
    verdictRoad: road.verdict,
    scoreDelta,
    powerDelta,
    verdictChange,
    powerUnknownNow: now.powerUnknown,
    powerUnknownRoad: road.powerUnknown,
    roadOver15: road.km != null && road.km > 15,
  };
}

const rows = [];
for (const s of SITES) rows.push(await siteRow(s));

const mdPath = process.argv[2];
const sortKey = (r) =>
  (r.error ? -100 : 0)
  + (r.verdictChange ? 1000 : 0)
  + Math.abs(r.scoreDelta || 0) * 10
  + (r.powerUnknownNow || r.powerUnknownRoad ? 5 : 0)
  + (r.roadOver15 ? 3 : 0);
rows.sort((a, b) => sortKey(b) - sortKey(a));

const fmtRow = (r) => {
  if (r.error) return `| ${r.id} | ${r.dataSource} | — | — | — | — | — | — | — | — | — | ${r.error} |`;
  const notes = [];
  if (r.verdictChange) notes.push('**verdict change**');
  if (r.powerUnknownNow) notes.push('Power unknown now');
  if (r.powerUnknownRoad) notes.push('Power unknown road');
  if (r.roadOver15) notes.push('road >15 km');
  const delta = r.scoreRoad - r.scoreNow;
  const deltaStr = delta > 0 ? `+${delta}` : `${delta}`;
  const subNow = r.kvNow != null && r.kvNow !== '—' ? `${r.subNow} (${r.kvNow} kV)` : r.subNow;
  const subRoad = r.kvRoad != null && r.kvRoad !== '—' ? `${r.subRoad} (${r.kvRoad} kV)` : r.subRoad;
  return `| ${r.id} | ${r.dataSource} | ${r.scoreNow} | ${r.scoreRoad} | ${deltaStr} | ${r.powerNow} | ${r.powerRoad} | ${r.kmNow ?? '—'} | ${r.kmRoad ?? '—'} | ${subNow} | ${subRoad} | ${r.verdictNow} | ${r.verdictRoad} | ${notes.join('; ') || '—'} |`;
};

const withData = rows.filter((r) => !r.error);
const missingReplay = rows.filter((r) => r.error);
const changed = withData.filter((r) => r.verdictChange || r.scoreDelta !== 0);

const lines = [
  '# Power distance: straight (browser catalog null) vs catalog road km',
  '',
  `Generated ${new Date().toISOString()} from \`power-distance-full-table.mjs\` on captured api-replay data.`,
  '',
  '**Now** = scoring lead uses straight × route factor (browser: substation catalog not loaded). **Road** = nearest ≥33 kV from full `substations_ap_tg.geojson` road km. Both columns use the **same** api-replay capture per site.',
  '',
  '**Data:** `preview api-replay (live capture)` = recorded from Vercel preview 2026-12-27. `golden fixture + api-replay` = golden pin fixture plus matching `test/golden/fixtures/api-replay/<id>.json` (re-recorded land grid where noted). Golden pins without an api-replay file are listed at the end.',
  '',
  '## Score or verdict change (sorted first)',
  '',
];
const hdr = '| Site | Data | Score now | Score road | Δ | Power now | Power road | km now | km road | Substation now | Substation road | Verdict now | Verdict road | Notes |';
const sep = '|------|------|-----------|------------|---|-----------|------------|--------|---------|----------------|-----------------|-------------|--------------|-------|';
if (changed.length) {
  lines.push(hdr, sep);
  for (const r of changed) lines.push(fmtRow(r));
} else {
  lines.push('_No verdict changes; rows below with |Δ score| > 0 are ordered by magnitude._', '');
}
lines.push('', '## All sites with api-replay data', '', hdr, sep);
for (const r of withData) lines.push(fmtRow(r));
if (missingReplay.length) {
  lines.push('', '## Golden pins — no api-replay file yet', '', '| Site | Data | Notes |', '|------|------|-------|');
  for (const r of missingReplay) lines.push(`| ${r.id} | ${r.dataSource} | ${r.error} |`);
}
lines.push('', '## Browser finding (removed from e2e)', '', 'Map layer may fetch `substations_ap_tg.geojson` but `loadSubstations()` is never called in app boot; `catalogLead` stays null and lead km equals option straight km until catalog is wired.', '');

const md = lines.join('\n');
if (mdPath) {
  fs.mkdirSync(path.dirname(mdPath), { recursive: true });
  fs.writeFileSync(mdPath, md);
  console.error(`Wrote ${mdPath}`);
}
console.log(JSON.stringify({ rows }, null, 2));