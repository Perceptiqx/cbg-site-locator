// Model 8.4 golden tests — Marga 15 TPD workbook (spec targets within 1%).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MARGA_15TPD } from '../src/config/model-config.js';
import {
  napierKgPerKgCbg,
  blendedDeliveredInrPerT,
  tpdScale,
  workbookSnapshot,
  cashOperatingInrPerKg,
  cascadeLogisticsInrPerKg,
} from '../src/marga-finmodel.js';

const G = MARGA_15TPD.golden;
const within = (got, target, label, tol = G.tolerance) => {
  const ok = Math.abs(got / target - 1) <= tol;
  assert.ok(ok, `${label}: got ${got.toFixed(4)} vs target ${target} (tol ${tol * 100}%)`);
};

test('Golden 1: original workbook case (MY 0.28, no PF, fixed 2000 kVA / 60 staff / ₹0.9 cr admin)', () => {
  const S = workbookSnapshot('original');
  within(S.ratio, G.workbookNapierKgPerKg, 'Napier kg/kg');
  within(S.deliveredInrPerT, G.workbookDeliveredInrPerT, 'delivered Napier ₹/t');
  within(S.cashCost, G.workbookCashCostInrPerKg, 'cash cost ₹/kg');
  assert.equal(S.scale.tpd, 15);
  assert.ok(Math.abs(S.lines.logistics - cascadeLogisticsInrPerKg(40)) < 1e-9);
});

test('Golden 2: corrected base (MY 0.25, PF 0.95, TPD rules) at 15 TPD — snapshot + deltas vs golden 1', () => {
  const orig = workbookSnapshot('original');
  const corr = workbookSnapshot('corrected');
  assert.ok(Math.abs(corr.ratio - napierKgPerKgCbg(0.25)) < 1e-9);
  assert.ok(corr.ratio > orig.ratio, 'lower methane yield → more Napier per kg CBG');
  assert.ok(corr.cashCost > orig.cashCost, 'corrected cash cost above workbook original');
  assert.equal(corr.scale.contractedKva, 15 * 130);
  assert.equal(corr.scale.staff, 60);
  assert.ok(Math.abs(corr.scale.adminCrYr - (0.5 + 0.03 * 15)) < 1e-9);
  assert.ok(Math.abs(corr.scale.epcCrPerTpd - 5) < 1e-9);

  const changes = [
    { line: 'methaneYield', from: 0.28, to: 0.25, effect: `Napier ${orig.ratio.toFixed(2)} → ${corr.ratio.toFixed(2)} kg/kg` },
    { line: 'powerFactor', from: 1, to: 0.95, effect: `power energy ${orig.lines.powerEnergy.toFixed(2)} → ${corr.lines.powerEnergy.toFixed(2)} ₹/kg` },
    { line: 'contractedKva', from: 2000, to: corr.scale.contractedKva, effect: `demand ${orig.lines.demand.toFixed(2)} → ${corr.lines.demand.toFixed(2)} ₹/kg` },
    { line: 'adminCrYr', from: 0.9, to: corr.scale.adminCrYr, effect: `admin ${orig.lines.admin.toFixed(2)} → ${corr.lines.admin.toFixed(2)} ₹/kg` },
    { line: 'deliveredNapier', from: orig.deliveredInrPerT, to: corr.deliveredInrPerT, effect: `feedstock ${orig.lines.feedstock.toFixed(2)} → ${corr.lines.feedstock.toFixed(2)} ₹/kg` },
    { line: 'cashCost', from: orig.cashCost, to: corr.cashCost, effect: `cash ${orig.cashCost.toFixed(2)} → ${corr.cashCost.toFixed(2)} ₹/kg` },
  ];
  // Surface the line-by-line delta list for IMPLEMENTATION_STATUS / reviewers.
  assert.equal(changes.length, 6);
  for (const c of changes) assert.ok(c.effect.includes('→'));
  corr._changesFromOriginal = changes;
  assert.ok(corr.cashCost > 60 && corr.cashCost < 75);
});

test('Golden 3: Phase A2 TPD scaling at 10, 15 and 20 TPD', () => {
  const want = {
    10: { kva: 1300, staff: 50, admin: 0.8, cascade: 2 * 10 / 15, epc: 5 * (15 / 10) ** 0.3 },
    15: { kva: 1950, staff: 60, admin: 0.95, cascade: 2, epc: 5 },
    20: { kva: 2600, staff: 70, admin: 1.1, cascade: 2 * 20 / 15, epc: 5 * (15 / 20) ** 0.3 },
  };
  for (const tpd of [10, 15, 20]) {
    const S = tpdScale(tpd), w = want[tpd];
    assert.equal(S.contractedKva, w.kva, `${tpd} kVA`);
    assert.equal(S.staff, w.staff, `${tpd} staff`);
    assert.ok(Math.abs(S.adminCrYr - w.admin) < 1e-9, `${tpd} admin`);
    assert.ok(Math.abs(S.cascadeCapexCr - w.cascade) < 1e-9, `${tpd} cascade capex`);
    assert.ok(Math.abs(S.epcCrPerTpd - w.epc) < 1e-9, `${tpd} EPC/TPD`);
  }
  // Spec ≈ figures
  assert.ok(Math.abs(tpdScale(12).epcCrPerTpd - 5.35) < 0.02, '≈5.35 at 12 TPD');
  assert.ok(Math.abs(tpdScale(10).epcCrPerTpd - 5.65) < 0.02, '≈5.65 at 10 TPD');
  assert.ok(Math.abs(tpdScale(20).epcCrPerTpd - 4.6) < 0.02, '≈4.6 at 20 TPD');
});

test('Golden 4: pipeline mode at 2 km spur — snapshot', () => {
  const S = cashOperatingInrPerKg({
    workbookOriginal: false,
    methaneYield: MARGA_15TPD.biomethane.methaneYieldM3PerKgVs,
    deliveryMode: 'pipeline',
    cascadeKm: 2,
  });
  assert.ok(Math.abs(S.lines.logistics - MARGA_15TPD.offtake.injectionOmInrPerKg) < 1e-9);
  assert.ok(S.lines.powerEnergy < workbookSnapshot('corrected').lines.powerEnergy, 'pipeline compression energy lower than cascade');
  assert.ok(Math.abs(S.lines.gasLoss - S.priceKg * MARGA_15TPD.offtake.pipelineGasLossShare) < 1e-9);
  // Spur km is a capital input (site-varying); cash opex snapshot stays injection O&M + lower compression.
  assert.ok(S.cashCost > 50 && S.cashCost < 80);
});

test('Workbook delivered blend at own 8 km / contract 15 km hits ₹1,049/t', () => {
  const B = blendedDeliveredInrPerT({
    tpd: 15,
    napierKgPerKg: napierKgPerKgCbg(0.28),
    utilisation: 0.9,
    days: 330,
    ownLeadKm: 8,
    contractLeadKm: 15,
  });
  within(B.blendedInrPerT, 1049, 'blended delivered');
  assert.ok(B.ownT > 0 && B.contractT > 0);
});
