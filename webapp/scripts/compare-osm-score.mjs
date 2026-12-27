#!/usr/bin/env node
import { loadFixture } from '../test/golden/load-fixture.js';
import { buildApiReplayLiveBag, evaluateGoldenWithApiReplay } from '../test/helpers/golden-eval-api-replay.mjs';
import { evaluateSite } from '../src/assessment.js';
import { snapshotAssessment } from '../test/helpers/golden-parity-expect.js';

const id = process.argv[2] || 'Kondapalli';
const { live, analysis } = await buildApiReplayLiveBag(id);
const fix = loadFixture(id);
const raw = { tpd: 15, scoringModel: '9.3.1' };
if (Number.isFinite(live.landcoverAtPin?.class)) raw.pinLandClass = live.landcoverAtPin.class;

const replaySnap = (await evaluateGoldenWithApiReplay(id)).snapshot;
const fixOsmSnap = snapshotAssessment(evaluateSite(raw, { ...live, osm: fix.live.osm }, analysis, null, {}));

console.log(JSON.stringify({
  id,
  roads: { replay: live.osm?.roads?.length, fixture: fix.live.osm?.roads?.length },
  replayTransform: replaySnap,
  withFixtureOsm: fixOsmSnap,
}, null, 2));