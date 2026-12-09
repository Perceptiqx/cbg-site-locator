/**
 * Model 8.6 §2 — Overture habitation clusters, road access, industry 250 m dedupe.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clusterHabitation, habitationFromOverture, dedupeIndustryLeads, overtureRoadAccess,
} from '../shared/overture-habitation.js';
import { habitationDistance } from '../src/habitation.js';
import { roadAccessGate, nearestAllWeatherKm } from '../src/site-gates.js';
import { mergeIndustryLeads } from '../api/_lib/overture.js';

test('8.6 building cluster ≥10 in 150 m → village point', () => {
  const buildings = [];
  for (let i = 0; i < 12; i++) {
    buildings.push({ lon: 80.25 + (i % 4) * 0.0004, lat: 16.88 + Math.floor(i / 4) * 0.0004 });
  }
  const villages = clusterHabitation(buildings, { minCount: 10, radiusM: 150 });
  assert.ok(villages.length >= 1);
  assert.equal(villages[0].basis, 'building_cluster');
  assert.ok(villages[0].buildingCount >= 10);
  assert.equal(villages[0].step, 'snapshot');
  const H = habitationFromOverture([80.25, 16.88], villages);
  assert.ok(H && Number.isFinite(H.km));
  assert.equal(H.basis, 'building_cluster');
});

test('8.6 sparse buildings (<10) do not invent a village', () => {
  const buildings = Array.from({ length: 5 }, (_, i) => ({ lon: 80.3 + i * 0.0002, lat: 16.9 }));
  assert.equal(clusterHabitation(buildings).length, 0);
});

test('8.6 habitationDistance prefers Overture cluster over place node', () => {
  const settlements = clusterHabitation(
    Array.from({ length: 15 }, (_, i) => ({ lon: 80.25 + (i % 5) * 0.0003, lat: 16.883 + Math.floor(i / 5) * 0.0003 })),
  );
  const H = habitationDistance([80.25, 16.883], {
    settlements,
    osm: { places: [{ d: 0.2, name: 'Far place', place: 'village' }], parts: { places: { ok: true } } },
  });
  assert.equal(H.basis, 'building_cluster');
  assert.equal(H.step, 'snapshot');
});

test('8.6 overtureRoadAccess uses class+surface; missing widens (null km)', () => {
  const hit = overtureRoadAccess([
    { d: 1.2, class: 'primary', surface: 'paved', step: 'snapshot' },
    { d: 0.4, class: 'track', surface: 'dirt' },
  ]);
  assert.equal(hit.km, 1.2);
  assert.equal(hit.step, 'snapshot');
  const miss = overtureRoadAccess([]);
  assert.equal(miss.km, null);
  assert.equal(miss.step, 'missing');
});

test('8.6 roadAccessGate records Overture source step', () => {
  const g = roadAccessGate({}, {
    overture_roads: [{ d: 0.8, class: 'secondary', surface: 'paved', step: 'snapshot' }],
  });
  assert.equal(g.status, 'pass');
  assert.equal(g.km, 0.8);
  assert.equal(g.field.step, 'snapshot');
  assert.match(g.field.source, /Overture/i);
});

test('8.6 industry leads dedupe at 250 m prefers APIIC over Overture', () => {
  const merged = dedupeIndustryLeads([
    { name: 'Overture mill', at: [80.25, 16.88], source: 'Overture places', d: 1 },
    { name: 'APIIC plot', at: [80.2505, 16.8802], source: 'APIIC public GIS', sourceId: 'apiic', d: 1.1 },
    { name: 'Far works', at: [80.30, 16.90], source: 'Overture places', d: 5 },
  ], 250);
  assert.equal(merged.length, 2);
  assert.match(merged[0].name, /APIIC/);
  assert.ok(merged.some(m => /Far/.test(m.name)));
});

test('8.6 mergeIndustryLeads gov + overture + osm', () => {
  const out = mergeIndustryLeads(
    [{ id: 'g1', name: 'Gov', point: [80.25, 16.88], sourceId: 'tgrac', d: 1 }],
    [{ id: 'o1', name: 'Ov', at: [80.2501, 16.8801], source: 'Overture places', d: 1 }],
    [{ id: 'osm1', name: 'OSM', at: [80.28, 16.90], type: 'mill', d: 3 }],
  );
  assert.ok(out.length >= 2);
  assert.ok(out.some(x => /Gov|tgrac|apiic/i.test(`${x.name}${x.source}${x.sourceId}`)));
});

test('8.6 nearestAllWeatherKm falls back to Overture roads', () => {
  const km = nearestAllWeatherKm({
    roads: [],
    overture_roads: [{ d: 1.5, class: 'primary', surface: 'paved' }],
  });
  assert.equal(km, 1.5);
});
