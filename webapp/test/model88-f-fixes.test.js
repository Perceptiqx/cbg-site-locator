import test from 'node:test';
import assert from 'node:assert/strict';
import { landUseGate } from '../src/site-gates.js';
import { decide, siteScore } from '../src/sitescore.js';
import { evaluateSite } from '../src/assessment.js';
import { MODEL_85_VERSION, normaliseScoringModel } from '../src/config/scoring-mode.js';
import { analysisViewModel } from '../src/ui/view-model.js';

test('8.8.1 F: cropland + habitation >0.5 km passes (not residential review)', () => {
  assert.equal(landUseGate({ pinLandClass: 40 }, null, undefined, { km: 1.2, basis: 'residential' }).status, 'pass');
  assert.equal(landUseGate({ pinLandClass: 40 }, null, undefined, { km: 0.3, basis: 'residential' }).status, 'review');
  assert.equal(landUseGate({ pinLandClass: 50 }, null, undefined, { km: 2, basis: 'residential' }).status, 'review');
  assert.equal(landUseGate({ pinLandClass: 40 }).status, 'pass');
});

test('8.8.1 F: tap-off verify is commercial terms only; no status confirm check', () => {
  const wells = Array.from({ length: 8 }, (_, i) => ({
    name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
    latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
    monthly: Array.from({ length: 8 }, () => ({ depth: 8 })), last_year: { depth: 7.0 }, age_days: 4,
  }));
  const live = {
    place: { state: 'Andhra Pradesh', district: 'NTR' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])), grid: null },
    gw: { stations: wells, category: { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: { roads: [{ d: 0.4, class: 'primary' }], lines: [], substations: [{ d: 2, name: 'SS', voltages_kv: [33] }] },
  };
  const an = {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
    cgs: { d: 40 }, cng: { d: 10 }, cng50: 4, mother: { d: 15 },
    ga: { code: '5.06', residual_tpd: 27 }, tapCluster: { plants: 1, tpd: 12 },
    cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40 }, live, an, null, {});
  const verify = A.decision.verify || [];
  assert.equal(verify.some(v => v.k === 'tapoff'), false, 'no tapoff status confirm check');
  const offtake = verify.find(v => v.k === 'offtake');
  assert.ok(offtake, 'offtake commercial terms remain');
  assert.match(offtake.text, /commercial terms|quantity|delivery point|pressure|gas quality/i);
  assert.doesNotMatch(offtake.text, /tap-off status|connection date/i);
  const factors = A.score.parts.offtake?.factors || [];
  const inj = factors.find(f => /injection|Nearest listed/i.test(f.basis || f.label || ''));
  if (inj?.basis) assert.doesNotMatch(inj.basis, /status .*confirm/i);
  const lu = A.score.gates.find(g => g.kind === 'landUse');
  assert.equal(lu?.status, 'pass', `Pin A cropland should pass, got ${lu?.status}`);
});

test('8.8.1 F: Decision and Money share one cash payback from build start', () => {
  const live = {
    place: { state: 'Andhra Pradesh', district: 'NTR' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])), grid: null },
    gw: { stations: [], category: { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: { roads: [{ d: 0.4, class: 'primary' }], lines: [], substations: [] },
  };
  const an = {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
    cgs: { d: 40 }, cng: { d: 10 }, cng50: 4,
    ga: { code: '5.06', residual_tpd: 27 }, tapCluster: { plants: 1, tpd: 12 },
    cascadeOutlets: [],
  };
  const A = evaluateSite({ tpd: 15, scoringModel: '8.8.2', pinLandClass: 40 }, live, an, null, {});
  const vm = analysisViewModel(A, { place: live.place });
  const basePayback = A.investment?.scenarios?.base?.paybackYears;
  assert.equal(vm.decision.keyNumbers.paybackYears, vm.money.paybackYears);
  assert.equal(vm.decision.keyNumbers.paybackYears, basePayback);
});

test('8.8.1 version label is 8.8.2', () => {
  assert.equal(MODEL_85_VERSION, '8.8.2');
  assert.equal(normaliseScoringModel('8.8.1'), '8.8.2');
  assert.equal(normaliseScoringModel('7.3k'), '8.8.2');
});
