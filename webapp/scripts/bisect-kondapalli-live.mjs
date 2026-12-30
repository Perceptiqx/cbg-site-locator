#!/usr/bin/env node
/**
 * Swap one `live` top-level field at a time: Node replay bag → browser dump values.
 * Usage: node scripts/bisect-kondapalli-live.mjs path/to/browser-dump.json
 */
import fs from 'node:fs';
import { buildApiReplayLiveBag } from '../test/helpers/golden-eval-api-replay.mjs';
import { evaluateSite } from '../src/assessment.js';
import { snapshotAssessment } from '../test/helpers/golden-parity-expect.js';

const dumpPath = process.argv[2];
if (!dumpPath) {
  console.error('Usage: bisect-kondapalli-live.mjs <browser-replay-dump.json>');
  process.exit(1);
}
const dump = JSON.parse(fs.readFileSync(dumpPath, 'utf8'));
const browserLive = dump.live;
const browserAnalysis = dump.analysis;
const id = dump.pin || 'Kondapalli';

const { live: nodeLive, analysis: nodeAnalysis } = await buildApiReplayLiveBag(id);
const raw = { tpd: 15, scoringModel: '9.3.1' };
if (Number.isFinite(nodeLive.landcoverAtPin?.class)) raw.pinLandClass = nodeLive.landcoverAtPin.class;

function scoreOf(live, analysis) {
  return snapshotAssessment(evaluateSite(raw, live, analysis, null, {}));
}

const base = scoreOf(nodeLive, nodeAnalysis);
const browserScore = dump.engine?.score ?? dump.dump?.score;
console.log(JSON.stringify({ id, nodeBaseline: base, browserReported: browserScore }, null, 2));

const keys = new Set([...Object.keys(nodeLive), ...Object.keys(browserLive || {})]);
const hits = [];
for (const key of [...keys].sort()) {
  const b = browserLive?.[key];
  const n = nodeLive[key];
  if (JSON.stringify(b) === JSON.stringify(n)) continue;
  const trial = { ...nodeLive, [key]: b };
  const snap = scoreOf(trial, nodeAnalysis);
  if (snap.score !== base.score || Math.abs((snap.marginKg || 0) - (base.marginKg || 0)) > 0.01) {
    hits.push({
      field: key,
      nodeScore: base.score,
      trialScore: snap.score,
      nodeMargin: base.marginKg,
      trialMargin: snap.marginKg,
      nodeSummary: summarize(n),
      browserSummary: summarize(b),
    });
  }
}

function summarize(v) {
  if (v == null) return null;
  if (keyish(v)) return v;
  if (Array.isArray(v)) return { arrayLen: v.length };
  if (typeof v === 'object') {
    if (v.routes?.length) return { routes: v.routes.length };
    if (v.roads?.length) return { roads: v.roads.length };
    if (v.stations?.length) return { stations: v.stations.length };
    return { keys: Object.keys(v).slice(0, 12) };
  }
  return v;
}

function keyish(v) {
  return false;
}

if (browserAnalysis && JSON.stringify(browserAnalysis) !== JSON.stringify(nodeAnalysis)) {
  const snap = scoreOf(nodeLive, browserAnalysis);
  hits.push({
    field: 'analysis (full browser object)',
    nodeScore: base.score,
    trialScore: snap.score,
    nodeMargin: base.marginKg,
    trialMargin: snap.marginKg,
  });
}

console.log(JSON.stringify({ swings: hits.sort((a, b) => Math.abs(b.trialScore - b.nodeScore) - Math.abs(a.trialScore - a.nodeScore)) }, null, 2));