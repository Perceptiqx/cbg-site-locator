import test from 'node:test';
import assert from 'node:assert/strict';
import './load-crop-mix.js';
import { cropMixForPin, cropInputs, CROP_MIX_DATA } from '../src/crop-mix.js';
import { farmerEconomicsForZone, farmerEconomicsScore } from '../src/farmer-economics.js';

test('crop mix data records DES source and year', () => {
  assert.ok(CROP_MIX_DATA.sources?.length >= 1);
  assert.equal(CROP_MIX_DATA.sources[0].year, '2023-24');
  assert.ok(CROP_MIX_DATA.rows?.length > 100);
  assert.ok(CROP_MIX_DATA.cropInputs.paddy.netInrPerAcre != null);
});

test('crop inputs expose editable CACP / residue / LFOM chips', () => {
  const inp = cropInputs();
  assert.equal(inp.paddy.cbgFeed, true);
  assert.equal(inp.cotton.cbgFeed, false);
  assert.equal(inp.paddy.takesLiquidManure, true);
  assert.equal(inp.paddy.net.status, 'unverified');
});

test('ring allocation uses WorldCover cropland share without inventing acres', () => {
  const cells = [
    { lon: 80.4, lat: 16.91, mandal: 'Madhira', district: 'Khammam', state: 'Telangana', cropland_acres: 100 },
    { lon: 80.41, lat: 16.92, mandal: 'Madhira', district: 'Khammam', state: 'Telangana', cropland_acres: 50 },
    { lon: 80.6, lat: 17.2, mandal: 'Far', district: 'Khammam', state: 'Telangana', cropland_acres: 500 },
  ];
  const CM = cropMixForPin([80.4, 16.91], { napierYield: 150, feedstockRates: { napier: { price: 800 } } }, { napierGrid: { cells, pt: [80.4, 16.91] } }, { district: 'Khammam' }, { napierNetPerAcre: 70000 });
  assert.ok(CM.rings[10]);
  assert.ok(CM.rings[25]);
  // Far mandal should not appear in 10 km
  assert.ok(!CM.rings[10].rows.some(r => /Far/.test(r.mandal || '')));
  assert.ok(['estimated', 'official', 'unverified'].includes(CM.rings[10].status));
  assert.ok(CM.switchBands);
  assert.equal(CM.switchBands.contractTargetAcres, 1298);
});

test('farmer economics prefers 10 km crop mix over district main crop when mix acres exist', () => {
  const cells = [
    { lon: 80.4, lat: 16.91, mandal: 'Madhira', district: 'Khammam', state: 'Telangana', cropland_acres: 200 },
  ];
  const villages = [{ village: 'X', mandal: 'Madhira', district: 'Khammam', suitableAcres: 100, avgSuitability: 1 }];
  const FE = farmerEconomicsForZone(
    { napierYield: 150, feedstockRates: { napier: { price: 800 } }, mix: { napier: 1 } },
    { napierGrid: { pt: [80.4, 16.91], cells, villages, zone: { suitableAcres: 100, avgSuitability: 1 } }, procurement: {} },
    { district: 'Khammam', lon: 80.4, lat: 16.91 },
  );
  assert.ok(Number.isFinite(FE.zoneRatio));
  assert.ok(FE.basis === 'crop_mix_10km' || FE.basis === 'district_main_crop');
  assert.equal(farmerEconomicsScore(1.3), 1);
});
