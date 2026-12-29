#!/usr/bin/env node
/** Unrounded weighted site-score parts for pin A (fixture OSM vs api-replay OSM). */
import { loadFixture } from '../test/golden/load-fixture.js';
import { buildApiReplayLiveBag, evaluateGoldenWithApiReplay } from '../test/helpers/golden-eval-api-replay.mjs';
import { evaluateSite } from '../src/assessment.js';
import { SITE_WEIGHTS } from '../src/sitescore.js';

function weightedSum(A) {
  const w = A.score.weights || SITE_WEIGHTS;
  const lines = [];
  let sum = 0;
  for (const [k, p] of Object.entries(A.score.parts || {})) {
    const c = (w[k] ?? 0) * (p.v ?? 0);
    sum += c;
    lines.push({ part: k, v: p.v, weight: w[k], contribution: c });
  }
  return { lines, sum, rounded: Math.round(sum), reported: A.score.score };
}

const fix = loadFixture('A');
const pin = { pinLandClass: fix.live.landcoverAtPin?.class ?? 40, tpd: 15, scoringModel: '9.3.1' };

const { live: replayLive, analysis } = await buildApiReplayLiveBag('A');
const replay = evaluateSite({ ...pin }, replayLive, analysis, null, {});

const fixtureOsm = evaluateSite({ ...pin }, { ...replayLive, osm: fix.live.osm }, analysis, null, {});

const replayEval = await evaluateGoldenWithApiReplay('A');

console.log(JSON.stringify({
  fixtureOsm: weightedSum(fixtureOsm),
  replayLiveBag: weightedSum(replay),
  evaluateGoldenWithApiReplay: { snapshot: replayEval.snapshot, ...weightedSum(replayEval.A) },
}, null, 2));