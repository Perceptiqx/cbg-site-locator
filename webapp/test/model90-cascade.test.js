/**
 * Model 9.0 cascade logistics sanity: 15 stations × 1,000 kg/day.
 * At 40 km → ~₹6.9/kg gross; at 80 km → ~₹11/kg.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cascadeLogistics, cascadeOpts } from '../src/logistics/cascade.js';

function stationsAt(km, n = 15) {
  return Array.from({ length: n }, (_, i) => ({
    name: `S${i}`, operator: 'Test CGD', type: 'cng',
    roadKm: km, straightKm: km, kgDay: 1000,
  }));
}

test('9.0 cascade: 15 stations at 40 km ≈ ₹6.9/kg gross', () => {
  // Fleet for 15 × 1,000 kg/day; ₹/kg on 90% PLF annual kg (15 TPD × 0.9 × 330).
  const dayKg = 15000;
  const C = cascadeLogistics({
    stations: stationsAt(40),
    dayKg,
    opts: { operatingDays: 330, annualKg: dayKg * 330 * 0.9, tollsInrPerKm: 0 },
  });
  assert.equal(C.alloc.stationsUsed, 15);
  assert.ok(C.absorbsAll);
  assert.equal(C.fleet.trucks, 4);
  assert.equal(C.fleet.cascades, 27);
  assert.equal(C.fleet.drivers, 9);
  const g = C.cost.grossInrPerKg;
  assert.ok(g > 6.5 && g < 7.3, `gross ${g} expected ~6.9`);
});

test('9.0 cascade: 15 stations at 80 km ≈ ₹11/kg gross', () => {
  const dayKg = 15000;
  const C = cascadeLogistics({
    stations: stationsAt(80),
    dayKg,
    opts: { operatingDays: 330, annualKg: dayKg * 330 * 0.9, tollsInrPerKm: 0 },
  });
  assert.equal(C.fleet.trucks, 7);
  assert.equal(C.fleet.cascades, 34);
  const g = C.cost.grossInrPerKg;
  assert.ok(g > 10.2 && g < 11.8, `gross ${g} expected ~11`);
});

test('9.0 cascade priors are unverified until quoted', () => {
  const O = cascadeOpts();
  assert.equal(O.usableKgTypeI, 800);
  assert.equal(O.capitalRecovery, 0.1315);
  assert.equal(O.spare, 0.15);
});
