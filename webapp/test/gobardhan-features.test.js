import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyGobardhanFeature,
  normalizeKvk,
  kvkLayers,
  gobardhanLayerConfigs,
  gobardhanLayerIds,
  validateKvks,
} from '../shared/gobardhan-features.js';
import { isOutsideCatchment, resolveCatchmentRadiusKm } from '../src/leave-analysis-core.js';

const sampleKvk = {
  id: 'kvk-1',
  kvkName: 'KVK Test District',
  address: 'Near canal',
  district: 'Khammam',
  state: 'Telangana',
  pincode: '507001',
  hostOrganizationName: 'PJTSAU',
  hostInstitutionAbbreviation: 'SAU',
  latitude: 17.25,
  longitude: 80.15,
  mappedPlantCount: 2,
  mappedPlants: [
    { sampurnPlantId: 'P-AAAA-TS-0001', plantName: 'P-AAAA-Demo Plant', distanceKm: 12.3, isPrimary: true },
    { sampurnPlantId: 'P-BBBB-TS-0002', plantName: 'Other', distanceKm: 40 },
  ],
};

test('classifyGobardhanFeature recognises KVK, plant and cluster shapes', () => {
  assert.equal(classifyGobardhanFeature(sampleKvk), 'kvk');
  assert.equal(classifyGobardhanFeature({ plantId: 'P-1', capacityTpd: 12, lat: 17, lng: 80 }), 'plant');
  assert.equal(classifyGobardhanFeature({ clusterId: 'c1', tapOffAvailable: true, lat: 17, lng: 80 }), 'cluster');
  assert.equal(classifyGobardhanFeature({}), null);
});

test('normalizeKvk and kvkLayers build filterable GeoJSON features', () => {
  const f = normalizeKvk(sampleKvk);
  assert.equal(f.properties.name, 'KVK Test District');
  assert.equal(f.properties.mapped_plants, 2);
  assert.equal(f.properties.primary_plant_id, 'P-AAAA-TS-0001');
  assert.equal(f.properties.linked_label, 'Linked to CBG plant(s)');
  assert.deepEqual(f.geometry.coordinates, [80.15, 17.25]);

  const layer = kvkLayers([sampleKvk]);
  assert.equal(layer.records, 1);
  assert.equal(layer.kvks.features[0].properties.category, 'Krishi Vigyan Kendra');
  assert.ok(gobardhanLayerIds().includes('kvks'));
  assert.equal(gobardhanLayerConfigs()[0].kind, 'Krishi Vigyan Kendra');
});

test('validateKvks rejects empty or mostly-invalid payloads', () => {
  assert.throws(() => validateKvks([]), /empty/);
  assert.throws(() => validateKvks([{ kvkName: 'bad' }]), /invalid/);
});

test('isOutsideCatchment uses haversine against the analysis ring', () => {
  const site = [80.25, 16.88];
  assert.equal(isOutsideCatchment([80.25, 16.88], site, 15), false);
  assert.equal(isOutsideCatchment([81.5, 17.5], site, 15), true);
  assert.equal(isOutsideCatchment(null, site, 15), false);
});

test('resolveCatchmentRadiusKm prefers DOM then draft then fallback', () => {
  assert.equal(resolveCatchmentRadiusKm({ draftRadius: 20, domRadius: 40, fallback: 25 }), 40);
  assert.equal(resolveCatchmentRadiusKm({ draftRadius: 20, domRadius: NaN, fallback: 25 }), 20);
  assert.equal(resolveCatchmentRadiusKm({ fallback: 25 }), 25);
});
