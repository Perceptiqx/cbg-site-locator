#!/usr/bin/env node
/**
 * Measure total score + part deltas when a score-path source is partial vs failed vs absent.
 * Uses api-replay live bag (recorded rounded API keys; exact pin for evaluateSite).
 */
import { buildApiReplayLiveBag } from '../test/helpers/golden-eval-api-replay.mjs';
import { evaluateSite } from '../src/assessment.js';
import { snapshotAssessment } from '../test/helpers/golden-parity-expect.js';
import { mergeUtilities } from '../src/live/industries.js';
import { osmAroundFromApiBody } from '../src/live/osm-api-transform.js';

const PARTS = ['economics', 'offtake', 'feedstock', 'water', 'power'];

function parts100(A) {
  const o = {};
  for (const k of PARTS) o[k] = Math.round((A.score.parts[k]?.v ?? 0) * 100);
  return o;
}

function scoreCase(id, label, overlay, mutate) {
  return buildApiReplayLiveBag(id, overlay).then(async (bag) => {
    let { live, analysis } = bag;
    if (mutate) live = mutate(JSON.parse(JSON.stringify(live)), bag);
    const rawInputs = { tpd: 15, scoringModel: '9.3.1' };
    if (Number.isFinite(live.landcoverAtPin?.class)) rawInputs.pinLandClass = live.landcoverAtPin.class;
    const A = evaluateSite(rawInputs, live, analysis, null, {});
    const snap = snapshotAssessment(A);
    return {
      label,
      score: snap.score,
      verdict: A.decision?.feasibility?.outcome,
      parts: parts100(A),
      blockStrong: !!A.score?.blockStrong,
      pendingGates: (A.score?.gates || []).filter((g) => g.status === 'pending').map((g) => g.kind),
    };
  });
}

function delta(base, row) {
  const d = { score: row.score - base.score, parts: {} };
  for (const k of PARTS) d.parts[k] = row.parts[k] - base.parts[k];
  return d;
}

async function runSite(id) {
  const base = await scoreCase(id, 'baseline', {}, null);
  const scenarios = [];

  const push = (label, mutate) => scenarios.push(scoreCase(id, label, {}, mutate));

  push('utilities absent', (live) => {
    delete live.utilities;
    live.err = { ...live.err, utilities: 'simulated unavailable' };
    if (live.osm) live.osm = mergeUtilities(osmAroundFromApiBody({ roads: live.osm.roads || [], lines: live.osm.lines || [], substations: live.osm.substations || [] }), null);
    return live;
  });
  push('utilities empty partial', (live) => {
    live.utilities = { substations: [], lines: [], gas: [], water: [], sources: [{ status: 'partial' }] };
    return live;
  });
  push('industries absent', (live) => {
    delete live.industries;
    live.err = { ...live.err, industries: 'simulated unavailable' };
    return live;
  });
  push('industries empty records', (live) => {
    live.industries = { records: [], sources: [{ status: 'partial' }], origin: 'live' };
    return live;
  });
  push('groundwater API timeout (empty live.gw.stations, snap kept — not production)', (live) => {
    const cat = live.gw?.category;
    live.gwWells = null;
    live.err = { ...live.err, gw: 'Groundwater timed out' };
    live.gw = { category: cat, stations: [], error: 'timeout' };
    return live;
  });
  push('groundwater API timeout (production: snap copied to live.gw.stations)', (live) => {
    const cat = live.gw?.category;
    const snap = live.gwWellsSnap?.stations;
    live.gwWells = null;
    live.err = { ...live.err, gw: 'Groundwater timed out' };
    live.gw = {
      ...(live.gw || {}),
      category: cat,
      stations: snap || [],
      fromSnapshot: !!snap?.length,
      error: 'timeout',
    };
    return live;
  });
  push('gwWellsSnap err (keep gw API body)', (live) => {
    live.err = { ...live.err, gwWellsSnap: 'snapshot missing' };
    delete live.gwWellsSnap;
    return live;
  });
  push('groundwater API + snap both gone', (live) => {
    live.err = { ...live.err, gw: 'timeout', gwWellsSnap: 'missing' };
    delete live.gwWellsSnap;
    live.gw = { category: live.gw?.category || null, stations: [] };
    return live;
  });
  push('flood unavailable err', (live) => {
    delete live.flood;
    live.err = { ...live.err, flood: 'screen unavailable' };
    return live;
  });
  push('flood partial empty', (live) => {
    live.flood = { partial: true, checked_at: new Date().toISOString() };
    return live;
  });
  push('place unavailable err', (live) => {
    delete live.place;
    live.err = { ...live.err, place: 'Nominatim busy' };
    return live;
  });
  push('soil unavailable err', (live) => {
    delete live.soil;
    live.err = { ...live.err, soil: 'WCS busy' };
    return live;
  });

  const rows = await Promise.all(scenarios);
  const out = { id, baseline: base, scenarios: rows.map((r) => ({ ...r, delta: delta(base, r) })) };
  console.log(JSON.stringify(out, null, 2));
  return out;
}

for (const id of process.argv.slice(2).length ? process.argv.slice(2) : ['A', 'Kondapalli']) {
  await runSite(id);
}