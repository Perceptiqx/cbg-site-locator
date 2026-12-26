import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { emptyLive, regionalCascadeKm } from '../src/missing-data.js';
import { decisionBriefHTML, decisionSummaryHTML } from '../src/summary-ui.js';

const pin = [80.25, 16.88];

test('8.5.1 empty live and failed live use the same estimated score', () => {
  const analysis = { pt: pin };
  const empty = evaluateSite({ tpd: 15, scoringModel: '8.5' }, {}, analysis);
  const failed = evaluateSite({ tpd: 15, scoringModel: '8.5' }, emptyLive('upstream failed'), analysis);

  assert.equal(empty.score.score, failed.score.score);
  assert.deepEqual(empty.score.range, failed.score.range);
  assert.equal(empty.inputs.landDataStep, 'estimate');
  assert.equal(failed.inputs.landDataStep, 'estimate');
});

test('8.5.1 missing land + no Napier grid → sign-up unknown; Strong blocked', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, {}, { pt: pin });
  const signUp = A.score.parts.feedstock.factors.find(f => f.label === 'Sign-up share');

  assert.equal(signUp.known, false);
  assert.equal(signUp.value, null);
  assert.equal(signUp.omitMidpoint, true);
  assert.equal(A.score.parts.feedstock.status, 'unknown');
  assert.equal(A.score.parts.feedstock.v, null);
  assert.equal(A.score.blockStrong, true);
  assert.ok(A.score.bandCap != null && A.score.bandCap <= 79);
});

test('8.5.1 no outlets and no injection in reach uses regional cascade kilometres', () => {
  const analysis = { pt: pin, cgs: { d: 50 }, cascadeOutlets: [] };
  const expected = regionalCascadeKm(analysis);
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, {}, analysis);
  const omitted = evaluateSite({ tpd: 15, scoringModel: '8.5' }, {}, { pt: pin, cgs: { d: 50 } });
  const failed = evaluateSite({ tpd: 15, scoringModel: '8.5' }, emptyLive('outlet fetch failed'), { pt: pin, cgs: { d: 50 } });

  assert.equal(A.inputs.roadKm, expected.value);
  assert.equal(omitted.inputs.roadKm, A.inputs.roadKm);
  assert.equal(failed.inputs.roadKm, A.inputs.roadKm);
  assert.equal(A.estimate.records.roadKm.step, 'estimate');
  assert.match(A.estimate.records.roadKm.method, /regional cascade/i);
  assert.ok(A.inputs.roadKm > 0);
});

test('8.5.1 decisive estimated-only inputs return CAN\'T DECIDE YET with score and key numbers', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, {}, { pt: pin });

  const undecided = ['CAN\'T DECIDE YET', 'Not yet verified: setback', 'Not yet verified: flood', 'Not yet verified: land use', 'Not yet verified: road access'];
  assert.ok(undecided.includes(A.decision.feasibility.outcome), A.decision.feasibility.outcome);
  assert.match(A.decision.feasibility.headline, /CAN'T DECIDE YET|Not yet verified/);
  assert.ok(undecided.includes(A.decision.investigate), A.decision.investigate);
  assert.ok(Number.isFinite(A.score.score));
  assert.ok(A.decision.feasibility.keyNumbers);
  assert.ok(A.decision.feasibility.missing.length > 0);
  assert.match(decisionBriefHTML(A), /CAN&#39;T DECIDE YET|Not yet verified/);
  assert.match(decisionSummaryHTML(A), /CAN&#39;T DECIDE YET|Not yet verified/);
});
