import test from 'node:test';
import assert from 'node:assert/strict';
import { ringAreaM2, ringMetrics, fmtAcres } from '../src/lib/geo.js';
import { dueDiligence } from '../src/land-intelligence.js';
import { landExplorerHTML, landDetailHTML } from '../src/land-explorer.js';
import { siteAnalysisActive } from '../src/site-inspect.js';

// ~1 acre square near 16.9N, 80.2E (≈63.6 m sides)
const acre = (() => {
  const lat = 16.9, lon = 80.2;
  const dLat = 63.6 / 110570, dLon = 63.6 / (111320 * Math.cos(lat * Math.PI / 180));
  return [[lon, lat], [lon + dLon, lat], [lon + dLon, lat + dLat], [lon, lat + dLat], [lon, lat]];
})();

test('four-corner parcel metrics report acres, sides and length×width', () => {
  const M = ringMetrics(acre);
  assert.ok(M.acres > 0.9 && M.acres < 1.15, `acres=${M.acres}`);
  assert.equal(M.corners, 4);
  assert.equal(M.sidesM.length, 4);
  assert.ok(M.lengthM > 60 && M.lengthM < 70);
  assert.ok(Math.abs(ringAreaM2(acre) - M.areaM2) < 1e-6);
  assert.ok(fmtAcres(M.acres).includes('.') || Number(fmtAcres(M.acres).replace(/,/g, '')) >= 1);
});

test('due diligence marks crop and ownership open without invented records', () => {
  const items = dueDiligence({}, {}, 15);
  assert.equal(items.find(i => i.id === 'crop').state, 'open');
  assert.equal(items.find(i => i.id === 'ownership').state, 'open');
  const html = landExplorerHTML({ enabled: false, mode: 'water' }, {}, {}, 15);
  assert.ok(html.includes('Land due diligence'));
  assert.ok(html.includes('Measure → Land'));
});

test('land detail advisor steps escape owner names', () => {
  const html = landDetailHTML({
    kind: 'Imported parcel', status: 'caution', name: 'Plot', ownership: 'Unverified',
    water: { depth: null, n: 0, nearestKm: null, wells: [], status: 'unknown' },
    mappedWater: null, ph: null, cover: 40, notes: 'test',
    record: { owner_name: '<b>x</b>', survey_number: '1', source_url: 'https://example.gov.in', record_date: '2026-01-01' },
  });
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.ok(html.includes('Advisor next steps'));
});

test('siteAnalysisActive is false without an open feas panel', () => {
  assert.equal(siteAnalysisActive(), false);
});
