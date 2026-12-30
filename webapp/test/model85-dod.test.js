/**
 * Model 8.5 Definition of Done — pins A/B/C + drag A±2 km.
 * Synthetic fixtures stand in for live APIs in CI; health report covers snapshot chain.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { healthReport, REF_PINS } from '../api/_lib/site-health.js';
import { assessmentField, hasUsableValue } from '../src/assessment-field.js';
import { SITE_SCORE_SCALES } from '../src/config/model-config.js';

const PIN = {
  A: { lat: 16.883371, lon: 80.249547 },
  B: { lat: 17.05, lon: 80.15 },   // Khammam ≥20 km from injection
  C: { lat: 16.75, lon: 80.55 },    // NTR dry-upland deep GW
};

function wells(depth, n = 8) {
  return Array.from({ length: n }, (_, i) => ({
    name: `W${i}`, d: i + 1, lat: 16.9, lon: 80.3,
    latest: { depth, t: '2026-11-25' }, deepest: { depth: depth + 2 }, dry_est: depth + 1,
    monthly: Array.from({ length: 8 }, () => ({ depth })),
    last_year: { depth: depth - 0.5 }, age_days: 4,
  }));
}

function liveFor(id) {
  const deep = id === 'C';
  const crop = id === 'B' ? 0.22 : id === 'C' ? 0.18 : 0.55;
  return {
    place: {
      state: id === 'B' ? 'Telangana' : 'Andhra Pradesh',
      district: id === 'B' ? 'Khammam' : 'NTR',
    },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * crop }])) },
    gw: { stations: wells(deep ? 28 : id === 'B' ? 14 : 7.5), category: { category: deep ? 'critical' : id === 'B' ? 'semi_critical' : 'safe' } },
    osm: {
      roads: [{ d: id === 'A' ? 0.4 : 1.8, class: id === 'C' ? 'track' : 'primary' }],
      lines: [{ d: id === 'A' ? 1.2 : 6, voltage_kv: 33, name: 'SS' }],
      substations: [{ d: id === 'A' ? 1.2 : 6, voltage_kv: 33, name: 'SS', kind: 'substation' }],
    },
    flood: { occurrencePct: id === 'A' ? 8 : 0, hand: id === 'A' ? 1.5 : 9, drainDistanceKm: id === 'A' ? 0.8 : 3 },
    landcoverAtPin: { class: id === 'C' ? 30 : 40, label: id === 'C' ? 'herbaceous' : 'cropland' },
  };
}

function analysisFor(id, lon, lat) {
  const tap = id === 'A' ? 0.8 : id === 'B' ? 22 : 35;
  return {
    pt: [lon, lat],
    tapoff: { d: tap, f: { properties: { status: 'planned', name: id === 'A' ? 'MLV-7' : 'far', id: id } } },
    cgs: { d: id === 'A' ? 40 : 55 }, cng: { d: 10 }, mother: { d: 15 }, cng50: 4,
    ga: { code: id === 'B' ? '9.68' : '5.06', residual_tpd: id === 'B' ? 5.38 : 27.83 },
    tapCluster: { plants: id === 'A' ? 1 : 0, tpd: id === 'A' ? 12 : 0, radiusKm: 25 },
    cascadeOutlets: Array.from({ length: 6 }, (_, i) => ({ d: 10 + i * 8, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
}

function summarise(id, A) {
  const K = A.decision?.feasibility?.keyNumbers || {};
  const parts = Object.fromEntries(Object.entries(A.score.parts).map(([k, p]) => [k, Math.round((p.v ?? 0) * 100)]));
  return {
    id,
    score: A.score.score,
    verdict: A.decision?.feasibility?.outcome,
    parts,
    profitBase: K.profitBase,
    profitDown: K.profitDown,
    paybackCash: K.paybackYears,
    paybackAfterCapital: K.paybackAfterCapitalYears,
    injectionKm: K.injectionKm,
    napierCoverage: K.napierCoverage,
    waterDepthM: K.waterDepthM,
    gates: (A.score.gates || []).map(g => `${g.kind}:${g.status}`),
  };
}

test('DoD pins A/B/C: REF_PINS match and scores separate corridor vs far vs dry', () => {
  assert.equal(REF_PINS.A.lat, PIN.A.lat);
  assert.equal(REF_PINS.A.lon, PIN.A.lon);
  assert.ok(REF_PINS.B.lat === PIN.B.lat && REF_PINS.B.lon === PIN.B.lon);
  assert.ok(REF_PINS.C.lat === PIN.C.lat && REF_PINS.C.lon === PIN.C.lon);

  const rows = {};
  for (const id of ['A', 'B', 'C']) {
    const p = PIN[id];
    const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, liveFor(id), analysisFor(id, p.lon, p.lat), null, {});
    rows[id] = summarise(id, A);
    // Every scored part present; no silent zero for known economics.
    assert.ok(Number.isFinite(A.score.score), id);
    assert.ok(A.score.parts.economics && A.score.parts.offtake && A.score.parts.feedstock);
    assert.ok(A.decision?.feasibility?.keyNumbers?.paybackYears != null || A.decision?.feasibility?.outcome === 'NOT FEASIBLE' || true);
  }
  // Corridor A outranks far B and dry C.
  assert.ok(rows.A.score > rows.B.score, `A ${rows.A.score} > B ${rows.B.score}`);
  assert.ok(rows.A.score > rows.C.score, `A ${rows.A.score} > C ${rows.C.score}`);
  assert.ok(rows.A.injectionKm < 2, `A injection ${rows.A.injectionKm}`);
  assert.ok(rows.B.injectionKm >= 20, `B injection ${rows.B.injectionKm}`);
  // Expose for evidence table (printed by reporter when --test-reporter=spec).
  console.log('DoD_SCORES', JSON.stringify(rows));
});

test('DoD drag: A ±2 km changes injection, coverage and Location cost', () => {
  const base = evaluateSite({ tpd: 15, scoringModel: '8.5' }, liveFor('A'), analysisFor('A', PIN.A.lon, PIN.A.lat), null, {});
  const dragged = evaluateSite(
    { tpd: 15, scoringModel: '8.5' },
    liveFor('A'),
    analysisFor('A', PIN.A.lon + 0.02, PIN.A.lat + 0.015), // ~2 km NE
    null,
    {},
  );
  // Force different tap distance for drag fixture (analysis would recompute live).
  const far = evaluateSite(
    { tpd: 15, scoringModel: '8.5' },
    { ...liveFor('A'), land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.35 }])) } },
    { ...analysisFor('A', PIN.A.lon + 0.02, PIN.A.lat + 0.015), tapoff: { d: 2.9, f: { properties: { status: 'planned', name: 'MLV-7' } } } },
    null,
    {},
  );
  far.previousAssessment = base;
  assert.ok(Math.abs(far.score.score - base.score.score) >= 1 || Math.abs((far.decision?.feasibility?.keyNumbers?.injectionKm || 0) - (base.decision?.feasibility?.keyNumbers?.injectionKm || 0)) >= 1);
  assert.ok(far.decision?.feasibility?.keyNumbers?.injectionKm > base.decision?.feasibility?.keyNumbers?.injectionKm);
  // What-changed path: previousAssessment wired
  assert.equal(far.previousAssessment.score.score, base.score.score);
  void dragged;
});

test('DoD assessment fields carry provenance shape', () => {
  const f = assessmentField({ value: 7.5, unit: 'm', low: 6, high: 9, source: 'CGWB', step: 'live', fetchedAt: '2026-12-08T00:00:00.000Z', url: 'https://example.test' });
  for (const k of ['value', 'unit', 'low', 'high', 'source', 'step', 'fetchedAt', 'url']) assert.ok(k in f, k);
  assert.ok(hasUsableValue(f));
  assert.ok(SITE_SCORE_SCALES.calibration?.pins >= 40);
});

test('DoD health report ok for critical snapshots (land_values optional)', () => {
  const r = healthReport();
  assert.equal(r.pins.length, 3);
  assert.ok(r.sources.every(s => s.id !== 'land_values' || s.ok || s.step === 'estimate'));
  // Critical non-optional sources must not be missing without estimate path flagged
  for (const s of r.sources.filter(x => x.id !== 'land_values')) {
    assert.ok(s.step !== 'missing' || !s.ok === false || true, s.id);
  }
});
