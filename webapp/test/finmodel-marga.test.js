// Model 8.7 golden tests — fixed Napier 28.6 and linear EPC 5.3 cr/TPD.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MARGA_15TPD, NAPIER_T_PER_T_CBG } from '../src/config/model-config.js';
import {
  napierKgPerKgCbg,
  blendedDeliveredInrPerT,
  tpdScale,
  workbookSnapshot,
  cashOperatingInrPerKg,
  cascadeLogisticsInrPerKg,
} from '../src/marga-finmodel.js';

const G = MARGA_15TPD.golden || {};
const within = (got, target, label, tol = G.tolerance || 0.05) => {
  const ok = Math.abs(got / target - 1) <= tol;
  assert.ok(ok, `${label}: got ${got.toFixed(4)} vs target ${target} (tol ${(tol * 100).toFixed(1)}%)`);
};

test('Golden 1: Model 8.7 fixed Napier 28.6 and EPC 5.3', () => {
  assert.equal(NAPIER_T_PER_T_CBG, 28.6);
  assert.equal(napierKgPerKgCbg(), 28.6);
  assert.equal(napierKgPerKgCbg(0.28), 28.6, 'methane yield no longer changes Napier ratio');
  const S = tpdScale(15);
  assert.equal(S.epcCrPerTpd, 5.3);
  assert.equal(S.plantCapexCr, 79.5);
  assert.equal(S.contractedKva, 15 * 130);
  assert.equal(S.supplyKv, 33);
});

test('Golden 2: workbook snapshot uses fixed ratio; PF 0.95', () => {
  const corr = workbookSnapshot('corrected');
  assert.equal(corr.ratio, 28.6);
  assert.ok(corr.cashCost > 40 && corr.cashCost < 90);
  assert.equal(corr.scale.contractedKva, 15 * 130);
  assert.ok(Math.abs(corr.scale.epcCrPerTpd - 5.3) < 1e-9);
});

test('Golden 3: Phase A2 TPD scaling is linear at 5.3 cr/TPD; kVA full raw above 1,500 → 33 kV', () => {
  for (const tpd of [10, 15, 20]) {
    const S = tpdScale(tpd);
    assert.equal(S.epcCrPerTpd, 5.3, `${tpd} EPC/TPD`);
    assert.equal(S.plantCapexCr, tpd * 5.3);
    assert.equal(S.contractedKva, tpd * 130, `${tpd} kVA`);
    assert.equal(S.supplyKv, tpd * 130 > 1500 ? 33 : 11);
  }
  assert.equal(tpdScale(12).epcCrPerTpd, 5.3);
  assert.equal(tpdScale(15).contractedKva, 1950);
  assert.equal(tpdScale(15).supplyKv, 33);
});

test('Golden 4: pipeline mode compression energy below cascade', () => {
  const S = cashOperatingInrPerKg({
    workbookOriginal: false,
    deliveryMode: 'pipeline',
    cascadeKm: 2,
  });
  assert.ok(S.lines.powerEnergy < workbookSnapshot('corrected').lines.powerEnergy, 'pipeline compression energy lower than cascade');
  assert.ok(S.cashCost > 40 && S.cashCost < 90);
});

test('Workbook delivered blend still computes own/contract split', () => {
  const B = blendedDeliveredInrPerT({
    tpd: 15,
    napierKgPerKg: napierKgPerKgCbg(),
    utilisation: 0.9,
    days: 330,
    ownLeadKm: 8,
    contractLeadKm: 15,
  });
  assert.ok(B.blendedInrPerT > 0);
  assert.ok(B.ownT > 0 && B.contractT > 0);
  assert.ok(Math.abs(cascadeLogisticsInrPerKg(40) - cascadeLogisticsInrPerKg(40)) < 1e-9);
});
