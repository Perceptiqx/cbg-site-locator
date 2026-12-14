/**
 * Model 8.7 golden pins — A / Shaligouraram / Kadiri / Korutla.
 * No engine mocks. TG pins load real snapshot power tiles.
 * Expected numerics in golden.json with ±2% tolerance.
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
import { querySnapshot } from '../api/_lib/osm-infra.js';
import { attachNapierGrid } from './golden/load-napier-grid.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN = JSON.parse(readFileSync(path.join(HERE, 'golden.json'), 'utf8'));
const CAPTURE = process.argv.includes('--capture') || process.env.GOLDEN_CAPTURE === '1';
const TOL = GOLDEN.tolerance ?? 0.02;

/** Real tap-off distances (km) for the four pins. */
const TAP_KM = { A: 0.8, Shaligouraram: 5.6, Kadiri: 120, Korutla: 88 };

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

function liveBase(id, pin) {
  const built = id === 'Korutla';
  const waterPin = id === 'Kadiri';
  const crop = waterPin ? 0.12 : 0.55;
  return {
    place: { state: pin.state, district: pin.district },
    land: {
      byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * crop, 50: built ? 0.4 : 0, 80: waterPin ? 0.2 : 0 }])),
      source: 'fixture',
    },
    // Kadiri fails on landcover water, not groundwater.
    gw: wells(8, 8, 'safe'),
    osm: {
      roads: [{ d: 0.6, class: 'primary', highway: 'primary' }],
      parts: { roads: { ok: true }, places: { ok: true }, power: { ok: true } },
      lines: [],
      substations: [],
      residential: built ? [{ d: 0.2, name: 'Ward', kind: 'residential' }] : [],
    },
    flood: { occurrencePct: 0, hand: 12, drainDistanceKm: 2 },
    landcoverAtPin: waterPin
      ? { class: 80, label: 'water' }
      : { class: built ? 50 : 40, label: built ? 'built-up' : 'cropland' },
    habitation: built ? [{ lon: pin.lon + 0.001, lat: pin.lat, buildings: 40, c: [pin.lon + 0.001, pin.lat] }] : [],
  };
}

/** AP pins: eligible 33 kV fixture (15 TPD → 1950 kVA). TG: real snapshot tiles. */
async function liveFor(id, pin) {
  const live = liveBase(id, pin);
  const tg = /telangana/i.test(pin.state);
  if (tg) {
    const snap = await querySnapshot([pin.lon, pin.lat], 'power');
    assert.ok(snap, `${id}: real power tiles must load`);
    assert.ok((snap.substations || []).length > 0, `${id}: real tiles must include substations (not a fixture)`);
    live.osm.substations = snap.substations;
    live.osm.lines = snap.lines || [];
    live.osm.parts.power = { ok: true, step: 'snapshot', tiles: snap.tiles || [] };
    live.osm.powerSource = 'snapshot';
  } else {
    // AP: 33 kV eligible assets for 1950 kVA contract demand.
    live.osm.lines = [
      { d: 3.2, voltage_kv: 33, name: `${id}-line-33`, kind: 'line', state: pin.state },
      { d: 4.0, voltage_kv: 11, name: `${id}-line-11`, kind: 'line', state: pin.state },
    ];
    live.osm.substations = [
      { d: 3.2, voltage_kv: 33, name: `${id}-SS-33`, kind: 'substation', state: pin.state },
      { d: 4.0, voltage_kv: 11, name: `${id}-SS-11`, kind: 'substation', state: pin.state },
    ];
  }
  attachNapierGrid(live, { pt: [pin.lon, pin.lat] }, { tpd: 15, days: 330, radius: 25 });
  return live;
}

function analysisFor(id, pin) {
  const tap = TAP_KM[id];
  const ga = /telangana/i.test(pin.state) ? '9.68' : '5.06';
  return {
    pt: [pin.lon, pin.lat],
    tapoff: { d: tap, f: { properties: { status: 'operational', name: id === 'A' ? 'MLV-7' : `${id}-tap`, id: `${id}-ip`, tapoff: true } } },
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
  const C = A.basisEconomics || A.economics;
  const inv = A.investment?.scenarios?.base;
  const lu = (A.score?.gates || []).find(g => g.kind === 'landUse');
  return {
    id,
    marginKg: C?.marginKg ?? null,
    downsideMargin: C?.downsideMargin ?? null,
    powerKg: C?.costs?.power ?? null,
    capitalKg: C?.costs?.capital ?? null,
    equityIrr: inv?.equityIrr ?? null,
    equityIrrPostTax: inv?.equityIrrPostTax ?? null,
    minDscr: inv?.minDscr ?? null,
    minDscrPostRamp: inv?.minDscrPostRamp ?? null,
    year3CfadsCr: inv?.year3CfadsCr ?? null,
    year3DebtServiceCr: inv?.year3DebtServiceCr ?? null,
    verdict: A.decision?.feasibility?.outcome,
    deliveryMode: A.inputs?.deliveryMode,
    napierRatio: A.inputs?.napierRatio,
    plantCapexCr: A.inputs?.plantCapexCr,
    landCapexCr: A.inputs?.landCapexCr,
    aidCr: C?.aidCr,
    fomKg: C?.fomNetInrPerKg,
    powerFactor: A.inputs?.powerFactor,
    contractedKva: A.inputs?.contractedKva ?? A.needs?.kva,
    supplyKv: A.inputs?.supplyKv ?? A.needs?.supplyKv,
    stateCreditKg: C?.stateCreditKg,
    tornado: C?.downside?.tornado?.map(t => t.label) || [],
    landUse: lu?.status,
    tapKm: TAP_KM[id],
  };
}

function near(actual, expected, label, tol = TOL) {
  if (expected == null) {
    assert.equal(actual, null, `${label}: expected null, got ${actual}`);
    return;
  }
  assert.ok(Number.isFinite(actual), `${label}: actual not finite (${actual})`);
  const band = Math.max(Math.abs(expected) * tol, Math.abs(expected) < 1 ? tol : 1e-6);
  assert.ok(Math.abs(actual - expected) <= band, `${label}: ${actual} vs ${expected} ±${tol * 100}% (band ${band})`);
}

test('8.7 version labels', () => {
  assert.equal(MODEL_LABEL, '9.3.1');
  assert.equal(SCORE_MODEL_VERSION, 'screening-9.3.1');
  assert.equal(ESTIMATION_VERSION, 'screening-9.3.1');
  assert.equal(MODEL_85_VERSION, '9.3.1');
  assert.equal(NAPIER_T_PER_T_CBG ?? NAPIER_CFG, 28.6);
  assert.equal(napierKgPerKgCbg(), 28.6);
  assert.equal(tpdScale(15).epcCrPerTpd, 5.3);
  assert.equal(tpdScale(15).plantCapexCr, 79.5);
  assert.equal(tpdScale(15).contractedKva, 1950);
  assert.equal(tpdScale(15).supplyKv, 33);
});

test('8.7 Pin A invariants + post-tax IRR', async () => {
  const pin = GOLDEN.pins.A;
  const A = evaluateSite({ tpd: 15, scoringModel: '8.7', pinLandClass: 40 }, await liveFor('A', pin), analysisFor('A', pin), null, { withSensitivity: true });
  const S = summarise('A', A);
  const I = A.inputs;
  const C = A.basisEconomics || A.economics;
  const B = A.investment?.scenarios?.base;

  assert.equal(I.napierRatio, 28.6);
  assert.ok(Math.abs(I.plantCapexCr - 79.5) < 0.05, `EPC ${I.plantCapexCr}`);
  assert.equal(I.landCapexCr, 0);
  assert.equal(I.deliveryMode, 'trunk', `basis should be injection from COD, got ${I.deliveryMode}`);
  assert.equal(I.interimDays, 0);
  assert.ok(C.aidCr > 0, 'central aid deducted');
  const fom = fomNetInrPerKg();
  assert.ok(Number.isFinite(fom));
  assert.ok(Math.abs((C.fomNetInrPerKg ?? fom) - fom) < 1e-9, 'one FOM value');
  assert.equal(I.powerFactor, 0.95);
  assert.equal(I.contractedKva, 1950);
  assert.equal(I.supplyKv, 33);
  assert.ok(Array.isArray(C.downside?.tornado) && C.downside.tornado.length >= 5, 'tornado items');
  assert.ok(C.downside?.badYear, 'bad-year line');
  assert.ok(C.downside.tornado.some(t => t.label === 'Output 80%'));
  assert.equal(C.downside.pipelineDelayKg, 0);
  assert.equal(C.downside.shockScale, 1);
  assert.notEqual(S.landUse, 'pending');
  assert.ok(['pass', 'review', 'fail'].includes(S.landUse), `land use ${S.landUse}`);

  assert.ok(B?.equityIrr > 0, `pre-tax ${B?.equityIrr}`);
  assert.ok(B?.equityIrrPostTax > 0, `post-tax ${B?.equityIrrPostTax}`);
  assert.ok(B.equityIrrPostTax <= B.equityIrr + 1e-9);

  const N = needs(I);
  assert.equal(N.kva, 1950);

  if (CAPTURE) {
    writeFileSync(path.join(HERE, 'golden.captured.json'), JSON.stringify({ A: S }, null, 2));
  }
  console.log('GOLDEN_A', JSON.stringify(S));
});

test('8.7 TG pins load real power tiles; state incentive 0', async () => {
  for (const id of ['Shaligouraram', 'Korutla']) {
    const pin = GOLDEN.pins[id];
    const live = await liveFor(id, pin);
    assert.equal(live.osm.powerSource, 'snapshot');
    assert.ok(live.osm.substations.length > 0, `${id} real substations`);
    assert.ok(!live.osm.substations.some(s => /fixture/i.test(s.name || '')), `${id} must not use fixture SS`);
    const landClass = id === 'Korutla' ? 50 : 40;
    const A = evaluateSite({ tpd: 15, scoringModel: '8.7', plantState: 'TG', pinLandClass: landClass }, live, analysisFor(id, pin), null, {});
    const C = A.basisEconomics || A.economics;
    assert.equal(C.stateCreditKg || 0, 0, `${id} TG state incentive must be 0`);
    assert.equal(C.capitalAid?.stateTotal || 0, 0);
    const lu = (A.score?.gates || []).find(g => g.kind === 'landUse');
    assert.notEqual(lu?.status, 'pending', `${id} land use pending`);
    assert.ok(['pass', 'review', 'fail'].includes(lu?.status), `${id} land use ${lu?.status}`);
  }
});

test('8.7 Kadiri NOT FEASIBLE on landcover water; Korutla land-use review', async () => {
  const kadiri = GOLDEN.pins.Kadiri;
  const liveK = await liveFor('Kadiri', kadiri);
  assert.equal(liveK.landcoverAtPin.class, 80);
  const Ak = evaluateSite({ tpd: 15, scoringModel: '8.7', pinLandClass: 80 }, liveK, analysisFor('Kadiri', kadiri), null, {});
  assert.equal(Ak.decision?.feasibility?.outcome, 'Not feasible');
  const luK = (Ak.score?.gates || []).find(g => g.kind === 'landUse');
  assert.equal(luK?.status, 'fail', `Kadiri land use fail on water, got ${luK?.status}`);
  assert.notEqual(luK?.status, 'pending');

  const kor = GOLDEN.pins.Korutla;
  const live = await liveFor('Korutla', kor);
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
  assert.notEqual(lu?.status, 'pending');
});

test('8.7 golden numeric expectations ±2% for all four pins', async () => {
  const rows = {};
  for (const [id, pin] of Object.entries(GOLDEN.pins)) {
    const raw = { tpd: 15, scoringModel: '8.7' };
    if (id === 'Kadiri') raw.pinLandClass = 80;
    if (id === 'Korutla') raw.pinLandClass = 50;
    const A = evaluateSite(raw, await liveFor(id, pin), analysisFor(id, pin), null, { withSensitivity: true });
    rows[id] = summarise(id, A);
  }
  console.log('GOLDEN_TABLE', JSON.stringify(rows, null, 2));

  if (CAPTURE) {
    writeFileSync(path.join(HERE, 'golden.captured.json'), JSON.stringify(rows, null, 2));
  }

  for (const [id, row] of Object.entries(rows)) {
    assert.notEqual(row.landUse, 'pending', `${id} land use`);
    assert.ok(['pass', 'review', 'fail'].includes(row.landUse), `${id} land use ${row.landUse}`);
    const exp = GOLDEN.expected?.[id];
    if (!exp) continue;
    near(row.marginKg, exp.marginKg, `${id} marginKg`);
    near(row.downsideMargin, exp.downsideMargin, `${id} downsideMargin`);
    near(row.powerKg, exp.powerKg, `${id} powerKg`);
    near(row.capitalKg, exp.capitalKg, `${id} capitalKg`);
    if (exp.equityIrr != null) near(row.equityIrr, exp.equityIrr, `${id} equityIrr`);
    else assert.equal(row.equityIrr, null, `${id} equityIrr null`);
    if (exp.equityIrrPostTax != null) near(row.equityIrrPostTax, exp.equityIrrPostTax, `${id} equityIrrPostTax`);
    else assert.equal(row.equityIrrPostTax, null, `${id} equityIrrPostTax null`);
    if (exp.minDscr != null) near(row.minDscr, exp.minDscr, `${id} minDscr`);
    if (exp.minDscrPostRamp != null) near(row.minDscrPostRamp, exp.minDscrPostRamp, `${id} minDscrPostRamp`);
    if (exp.year3CfadsCr != null) near(row.year3CfadsCr, exp.year3CfadsCr, `${id} year3CfadsCr`);
    if (exp.year3DebtServiceCr != null) near(row.year3DebtServiceCr, exp.year3DebtServiceCr, `${id} year3DebtServiceCr`);
    assert.equal(row.verdict, exp.verdict, `${id} verdict`);
    if (exp.landUse) assert.equal(row.landUse, exp.landUse, `${id} landUse`);
  }
  assert.equal(rows.Kadiri.verdict, 'Not feasible');
});
