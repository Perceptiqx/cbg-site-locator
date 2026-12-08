import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { GLOBALS, INJECTION_POINT_STATUS, INTERIM_INJECTION_81 } from '../src/config/model-config.js';
import {
  injectionAccessMultiplier,
  injectionLeadExtraMonths,
  normaliseInjectionStatus,
  offtakeFactors,
} from '../src/sitescore.js';

const wells = Array.from({ length: 8 }, (_, i) => ({
  name: `W${i}`, d: i + 1, lat: 17, lon: 80,
  latest: { depth: 8, t: '2026-11-25' }, last_year: { depth: 7.5 }, age_days: 4,
}));
const live = {
  place: { state: 'Andhra Pradesh', district: 'NTR' },
  land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])) },
  gw: { stations: wells, category: { category: 'safe' } },
};
const analysis = (status = 'planned') => ({
  pt: [80.25026, 16.883361], score: 80, cng: { d: 9.6 }, mother: { d: 15 },
  cgs: { d: 30, f: { properties: { status: 'Operational', name: 'CGS' } } },
  tapoff: { d: 0.9, f: { properties: { status, name: 'MLV-7' } } },
  cng50: 4, ga: { code: '5.06', residual_tpd: 27.83 },
  tapCluster: { radiusKm: 25, plants: 1, tpd: 12 },
  cascadeOutlets: [{ d: 9.6, type: 'cng', name: 'A', operator: 'BGL' }],
});

test('Phase 8: injection_point_status library priors', () => {
  assert.equal(INJECTION_POINT_STATUS.multipliers.commissioned, 1);
  assert.equal(INJECTION_POINT_STATUS.multipliers.under_construction, 0.85);
  assert.equal(INJECTION_POINT_STATUS.multipliers.planned, 0.7);
  assert.equal(INJECTION_POINT_STATUS.multipliers.unknown, 0.7);
  assert.equal(INJECTION_POINT_STATUS.plannedLeadExtraMonths, 6);
  assert.equal(GLOBALS.injection_point_status.status, 'estimated');
  assert.equal(normaliseInjectionStatus('Operational'), 'commissioned');
  assert.equal(normaliseInjectionStatus('under construction'), 'under_construction');
  assert.equal(normaliseInjectionStatus('planned'), 'planned');
  assert.equal(normaliseInjectionStatus(null), 'unknown');
  assert.equal(injectionAccessMultiplier('planned'), 0.7);
  assert.equal(injectionLeadExtraMonths('planned'), 6);
  assert.equal(injectionLeadExtraMonths('commissioned'), 0);
});

test('Phase 8: access multipliers by status', () => {
  const access = status => offtakeFactors({
    tpd: 15, scoringModel: '8.3',
    analysis: { tapoff: { d: 1, f: { properties: { status } } }, cgs: { d: 50 }, tapCluster: { radiusKm: 25, plants: 0, tpd: 0 } },
    estimates: { inputs: { cascadePlan: { outletsUsed: 6, weightedKm: 20, shortfallPct: 0 } } },
  }, { best: { mode: 'trunk', leadMonths: 9 } }).find(f => f.label === 'Pipeline injection access').value;

  assert.equal(access('commissioned'), 1);
  assert.ok(Math.abs(access('under construction') - 0.85) < 1e-9);
  assert.ok(Math.abs(access('planned') - 0.7) < 1e-9);
  assert.ok(Math.abs(access(undefined) - 0.7) < 1e-9);
});

test('Phase 8: planned status adds lead months and interim cascade days', () => {
  const planned = evaluateSite({ tpd: 15, scoringModel: '8.3' }, live, analysis('planned'));
  const liveIp = evaluateSite({ tpd: 15, scoringModel: '8.3' }, live, analysis('commissioned'));
  assert.equal(planned.inputs.injectionPointStatus, 'planned');
  assert.equal(planned.inputs.pipelineLeadMonths, INTERIM_INJECTION_81.months + 6);
  assert.equal(liveIp.inputs.pipelineLeadMonths, INTERIM_INJECTION_81.months);
  assert.ok(planned.inputs.interimDays > liveIp.inputs.interimDays);

  const access = planned.score.parts.offtake.factors.find(f => f.label === 'Pipeline injection access');
  assert.ok(access.value > 0.65 && access.value < 0.75, `planned access ${access.value}`);
  assert.match(access.basis, /planned/);

  const timing = planned.score.parts.offtake.factors.find(f => f.label === 'Commissioning timing, GAIL route');
  assert.ok(timing.value < 0.7, `planned timing ${timing.value} reflects +6 months`);
});
