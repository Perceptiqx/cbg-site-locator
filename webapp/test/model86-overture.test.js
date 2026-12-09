/**
 * Model 8.6 §2 — Overture 100 m habitation grid, road access, industry 250 m dedupe.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clusterHabitation, gridHabitation, habitationFromGrid, habitationFromOverture,
  dedupeIndustryLeads, overtureRoadAccess, HABITATION_CELL_M,
} from '../shared/overture-habitation.js';
import { habitationDistance } from '../src/habitation.js';
import { roadAccessGate, nearestAllWeatherKm } from '../src/site-gates.js';
import { mergeIndustryLeads } from '../api/_lib/overture.js';

test('8.6 habitation grid: 100 m cells with building counts; no footprints', () => {
  // Force all 12 centroids into the same 100 m cell by jittering around one centre.
  const lon0 = 80.2502, lat0 = 16.8802;
  const buildings = Array.from({ length: 12 }, (_, i) => ({
    lon: lon0 + (i % 4) * 1e-6, lat: lat0 + Math.floor(i / 4) * 1e-6,
  }));
  const cells = gridHabitation(buildings);
  assert.equal(cells.length, 1);
  assert.equal(cells[0].cellM, HABITATION_CELL_M);
  assert.equal(cells[0].buildingCount, 12);
  const H = habitationFromGrid([lon0, lat0], cells);
  assert.ok(H && Number.isFinite(H.km));
  assert.equal(H.basis, 'habitation_grid');
  assert.ok(H.buildingCount >= 10);
});

test('8.6 sparse buildings (<10 per cell) do not set setback habitation', () => {
  const buildings = Array.from({ length: 5 }, (_, i) => ({ lon: 80.3 + i * 0.002, lat: 16.9 }));
  const cells = gridHabitation(buildings);
  assert.equal(habitationFromGrid([80.3, 16.9], cells), null);
  assert.equal(clusterHabitation(buildings).length, 0);
});

test('8.6 habitationDistance prefers Overture grid over place node', () => {
  const lon0 = 80.2502, lat0 = 16.8832;
  const cells = gridHabitation(
    Array.from({ length: 15 }, (_, i) => ({ lon: lon0 + (i % 5) * 1e-6, lat: lat0 + Math.floor(i / 5) * 1e-6 })),
  );
  const H = habitationDistance([lon0, lat0], {
    habitation: cells,
    osm: { places: [{ d: 0.2, name: 'Far place', place: 'village' }], parts: { places: { ok: true } } },
  });
  assert.equal(H.basis, 'habitation_grid');
  assert.equal(H.step, 'snapshot');
});

test('8.6 habitationFromOverture still reads legacy cluster settlements', () => {
  const villages = clusterHabitation(
    Array.from({ length: 12 }, (_, i) => ({ lon: 80.25 + (i % 4) * 0.0003, lat: 16.88 + Math.floor(i / 4) * 0.0003 })),
  );
  assert.ok(villages.length >= 1);
  const H = habitationFromOverture([80.25, 16.88], villages);
  assert.ok(H && Number.isFinite(H.km));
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

test('8.6 roadAccessGate uses OSM road tiles (not Overture)', () => {
  const g = roadAccessGate({}, {
    roads: [{ d: 0.8, class: 'secondary', highway: 'secondary', step: 'snapshot' }],
  });
  assert.equal(g.status, 'pass');
  assert.equal(g.km, 0.8);
  assert.equal(g.field.step, 'snapshot');
  assert.match(g.field.source, /OSM/i);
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

test('8.6 nearestAllWeatherKm uses OSM roads only', () => {
  assert.equal(nearestAllWeatherKm({
    roads: [],
    overture_roads: [{ d: 1.5, class: 'primary', surface: 'paved' }],
  }), null);
  assert.equal(nearestAllWeatherKm({
    roads: [{ d: 1.5, class: 'primary' }],
  }), 1.5);
});
