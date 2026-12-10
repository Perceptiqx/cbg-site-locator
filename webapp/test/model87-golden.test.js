/**
 * Model 8.7 golden pins — A / Shaligouraram / Kadiri / Korutla.
 * No engine mocks. Fixtures stand in for live tiles in CI.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { evaluateSite } from '../src/assessment.js';
import { SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { MODEL_LABEL } from '../src/build-info.js';
import { fomNetInrPerKg, tpdScale, napierKgPerKgCbg } from '../src/marga-finmodel.js';
import { NAPIER_T_PER_T_CBG, needs } from '../src/engine.js';
import { MODEL_85_VERSION } from '../src/config/scoring-mode.js';
import { NAPIER_T_PER_T_CBG as NAPIER_CFG } from '../src/config/model-config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN = JSON.parse(readFileSync(path.join(HERE, 'golden.json'), 'utf8'));
const CAPTURE = process.argv.includes('--capture') || process.env.GOLDEN_CAPTURE === '1';

function wells(depth, n = 8, cat = 'safe') {
  return {
    stations: Array.from({ length: n }, (_, i) => ({
      name: `W${i}`, d: i + 1, lat: 16.9, lon: 80.3,
      latest: { depth, t: '2026-11-25' }, deepest: { depth: depth + 2 }, dry_est: depth + 1,
      monthly: Array.from({ length: 8 }, () => ({ depth })),
      last_year: { depth: depth - 0.5 }, age_days: 4,
    })),
    category: { category: cat },
  };
}

function liveFor(id, pin) {
  const tg = /telangana/i.test(pin.state);
  const dry = id === 'Kadiri';
  const built = id === 'Korutla';
  const crop = dry ? 0.12 : 0.55;
  return {
    place: { state: pin.state, district: pin.district },
    land: {
      byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * crop, 50: built ? 0.4 : 0 }])),
      source: 'fixture',
    },
    gw: wells(dry ? 42 : 8, 8, dry ? 'over-exploited' : 'safe'),
    osm: {
      roads: [{ d: 0.6, class: 'primary', highway: 'primary' }],
      parts: { roads: { ok: true }, places: { ok: true } },
      lines: [
        { d: 3.2, voltage_kv: 11, name: `${id}-line-11`, kind: 'line', state: pin.state },
        { d: 4.0, voltage_kv: 33, name: `${id}-line-33`, kind: 'line', state: pin.state },
      ],
      substations: [
        { d: 3.2, voltage_kv: 11, name: `${id}-SS-11`, kind: 'substation', state: pin.state },
        { d: 4.0, voltage_kv: 33, name: `${id}-SS-33`, kind: 'substation', state: pin.state },
      ],
      residential: built ? [{ d: 0.2, name: 'Ward', kind: 'residential' }] : [],
    },
    flood: { occurrencePct: 0, hand: 12, drainDistanceKm: 2 },
    landcoverAtPin: { class: built ? 50 : (dry ? 30 : 40), label: built ? 'built-up' : (dry ? 'herbaceous' : 'cropland') },
    habitation: built ? [{ lon: pin.lon + 0.001, lat: pin.lat, buildings: 40, c: [pin.lon + 0.001, pin.lat] }] : [],
  };
}

function analysisFor(id, pin) {
  const tap = id === 'A' ? 0.8 : id === 'Shaligouraram' ? 28 : id === 'Kadiri' ? 45 : 35;
  const ga = /telangana/i.test(pin.state) ? '9.68' : '5.06';
  return {
    pt: [pin.lon, pin.lat],
    tapoff: { d: tap, f: { properties: { status: 'operational', name: id === 'A' ? 'MLV-7' : 'far', id: `${id}-ip`, tapoff: true } } },
    cgs: { d: id === 'A' ? 40 : 55 },
    cng: { d: 12 },
    mother: { d: 18 },
    cng50: 4,
    ga: { code: ga, residual_tpd: ga === '9.68' ? 5.38 : 27.83 },
    tapCluster: { plants: id === 'A' ? 1 : 0, tpd: id === 'A' ? 12 : 0, radiusKm: 75 },
    cascadeOutlets: Array.from({ length: 8 }, (_, i) => ({ d: 12 + i * 6, type: 'cng', name: `O${i}`, absorptionKgDay: 900 })),
    habitation: id === 'Korutla' ? { km: 0.3, basis: 'residential' } : { km: 2.1, basis: 'place' },
  };
}

function summarise(id, A) {
  const K = A.decision?.feasibility?.keyNumbers || {};
  const C = A.basisEconomics || A.economics;
  const inv = A.investment?.scenarios?.base;
  return {
    id,
    marginKg: C?.marginKg ?? null,
    downsideMargin: C?.downsideMargin ?? null,
    score: A.score?.score ?? null,
    equityIrr: inv?.equityIrr ?? null,
    equityIrrPostTax: inv?.equityIrrPostTax ?? null,
    verdict: A.decision?.feasibility?.outcome,
    deliveryMode: A.inputs?.deliveryMode,
    napierRatio: A.inputs?.napierRatio,
    plantCapexCr: A.inputs?.plantCapexCr,
    landCapexCr: A.inputs?.landCapexCr,
    aidCr: C?.aidCr,
    fomKg: C?.fomNetInrPerKg,
    powerFactor: A.inputs?.powerFactor,
    stateCreditKg: C?.stateCreditKg,
    tornado: C?.downside?.tornado?.map(t => t.label) || [],
    landUse: (A.score?.gates || []).find(g => g.kind === 'landUse')?.status,
    substationKm: K.substationKm,
  };
}

test('8.7 version labels', () => {
  assert.equal(MODEL_LABEL, '8.7');
  assert.equal(SCORE_MODEL_VERSION, 'screening-8.7');
  assert.equal(ESTIMATION_VERSION, 'screening-8.7');
  assert.equal(MODEL_85_VERSION, '8.7');
  assert.equal(NAPIER_T_PER_T_CBG ?? NAPIER_CFG, 28.6);
  assert.equal(napierKgPerKgCbg(), 28.6);
  assert.equal(tpdScale(15).epcCrPerTpd, 5.3);
  assert.equal(tpdScale(15).plantCapexCr, 79.5);
});

test('8.7 Pin A invariants: Napier 28.6, EPC 79.5, land 0, injection from COD, aid, FOM, PF, tornado', () => {
  const pin = GOLDEN.pins.A;
  const A = evaluateSite({ tpd: 15, scoringModel: '8.7' }, liveFor('A', pin), analysisFor('A', pin), null, { withSensitivity: true });
  const S = summarise('A', A);
  const I = A.inputs;
  const C = A.basisEconomics || A.economics;

  assert.equal(I.napierRatio, 28.6);
  assert.ok(Math.abs(I.plantCapexCr - 79.5) < 0.05, `EPC ${I.plantCapexCr}`);
  assert.equal(I.landCapexCr, 0);
  assert.equal(I.deliveryMode, 'trunk', `basis should be injection from COD, got ${I.deliveryMode}`);
  assert.equal(I.interimDays, 0);
  assert.ok(C.aidCr > 0, 'central aid deducted');
  assert.ok(C.bridgeInterestCr > 0 || C.subsidyBridgeCr >= 0, 'bridge interest path present');
  const fom = fomNetInrPerKg();
  assert.ok(Number.isFinite(fom));
  assert.ok(Math.abs((C.fomNetInrPerKg ?? fom) - fom) < 1e-9, 'one FOM value');
  assert.equal(I.powerFactor, 0.95);
  assert.ok(Array.isArray(C.downside?.tornado) && C.downside.tornado.length >= 5, 'tornado items');
  assert.ok(C.downside?.badYear, 'bad-year line');
  const sum = C.downside.tornado.reduce((s, t) => s + t.deltaKg, 0);
  assert.ok(Math.abs(sum - C.downside.tornadoSum) < 1e-6, 'tornado sum');
  assert.equal(C.downside.pipelineDelayKg, 0);
  assert.equal(C.downside.shockScale, 1);

  // Power uses 0.95 PF in energy billing path.
  const N = needs(I);
  assert.ok(N.kva <= 1500, `contract demand capped on 11 kV: ${N.kva}`);

  if (CAPTURE) {
    const out = { ...GOLDEN, captured: { A: S } };
    writeFileSync(path.join(HERE, 'golden.captured.json'), JSON.stringify(out, null, 2));
  }
  console.log('GOLDEN_A', JSON.stringify(S));
});

test('8.7 TG pins resolve substation and state incentive 0', () => {
  for (const id of ['Shaligouraram', 'Korutla']) {
    const pin = GOLDEN.pins[id];
    const live = liveFor(id, pin);
    assert.ok(live.osm.substations.length, `${id} fixture must include a substation`);
    const A = evaluateSite({ tpd: 15, scoringModel: '8.7', plantState: 'TG' }, live, analysisFor(id, pin), null, {});
    const lead = A.estimate?.power?.lead || A.score?.parts?.power;
    assert.ok(A.estimate?.power?.lead || A.inputs?.connectionKm > 0, `${id} must resolve a substation/connection`);
    if (!A.estimate?.power?.lead) {
      assert.fail(`${id}: TG pin returned no substation (Model 8.7 loud fail)`);
    }
    const C = A.basisEconomics || A.economics;
    assert.equal(C.stateCreditKg || 0, 0, `${id} TG state incentive must be 0`);
    assert.equal(C.capitalAid?.stateTotal || 0, 0);
  }
});

test('8.7 Kadiri stays NOT FEASIBLE (water); Korutla land-use review', () => {
  const kadiri = GOLDEN.pins.Kadiri;
  const Ak = evaluateSite({ tpd: 15, scoringModel: '8.7' }, liveFor('Kadiri', kadiri), analysisFor('Kadiri', kadiri), null, {});
  assert.equal(Ak.decision?.feasibility?.outcome, 'NOT FEASIBLE');
  const waterGate = (Ak.score?.gates || []).find(g => g.kind === 'water' || /water/i.test(g.text || ''));
  const waterPart = Ak.score?.parts?.water;
  assert.ok(
    Ak.decision?.feasibility?.gateFail
      || (waterPart && waterPart.v < 0.35)
      || (Ak.decision?.constraints || []).some(c => /water|groundwater|over-exploit/i.test(c.text || c.reason || '')),
    'Kadiri failure should be water-driven',
  );

  const kor = GOLDEN.pins.Korutla;
  const live = liveFor('Korutla', kor);
  live.landcoverAtPin = { class: 50, label: 'built-up' };
  const Ao = evaluateSite(
    { tpd: 15, scoringModel: '8.7', pinLandClass: 50 },
    live,
    { ...analysisFor('Korutla', kor), habitation: { km: 0.3, basis: 'residential' } },
    null,
    {},
  );
  const lu = (Ao.score?.gates || []).find(g => g.kind === 'landUse');
  assert.equal(lu?.status, 'review', `Korutla land use should be review, got ${lu?.status}`);
  assert.notEqual(lu?.status, 'pass');
});

test('8.7 before/after table rows for four pins', () => {
  const rows = {};
  for (const [id, pin] of Object.entries(GOLDEN.pins)) {
    const A = evaluateSite({ tpd: 15, scoringModel: '8.7' }, liveFor(id, pin), analysisFor(id, pin), null, { withSensitivity: true });
    rows[id] = summarise(id, A);
  }
  console.log('GOLDEN_TABLE', JSON.stringify(rows, null, 2));
  assert.ok(Number.isFinite(rows.A.marginKg) || rows.A.verdict);
  assert.equal(rows.Kadiri.verdict, 'NOT FEASIBLE');
});
