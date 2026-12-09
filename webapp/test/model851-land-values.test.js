import test from 'node:test';
import assert from 'node:assert/strict';
import { landLakhPerAcre, landValueAssessment, LAND_VALUES_SNAPSHOT } from '../src/land-values.js';
import { siteWorksInrPerKg } from '../src/location-cost.js';
import { parseIgrsHtml, aggregateMandalMedians } from '../scripts/data/fetchers/land_values_snapshot.mjs';

test('land snapshot has mandal medians and never represents them as live IGRS observations', () => {
  assert.ok(LAND_VALUES_SNAPSHOT.records.length > 0);
  assert.ok(LAND_VALUES_SNAPSHOT.records.every(row => row.mandal && row.medianLakhPerAcre > 0));
  assert.ok(LAND_VALUES_SNAPSHOT.records.every(row => row.step === 'estimate'));
});

test('mandal median is adjusted by road distance instead of a flat project-cost rate', () => {
  const near = landValueAssessment([80.25, 16.91], { district: 'NTR', mandal: 'Penuganchiprolu', roadKm: 0.4 });
  const far = landValueAssessment([80.25, 16.91], { district: 'NTR', mandal: 'Penuganchiprolu', roadKm: 12 });
  assert.equal(near.base, 22);
  assert.ok(near.value > far.value);
  assert.notEqual(landLakhPerAcre([80.25, 16.91], { district: 'NTR', mandal: 'Penuganchiprolu', roadKm: 5 }), 30);
});

test('site works derives land capex from the matched land rate when explicit capex is absent', () => {
  const works = siteWorksInrPerKg({
    tpd: 15,
    days: 330,
    utilisationPct: 90,
    analysis: { pt: [80.25, 16.91] },
    estimates: { inputs: { plantLandAcres: 9, landCapexCr: 0, waterCapexLakh: 0, years: 15, interestPct: 10 } },
  }, { roadAccessKm: 0.4 });
  assert.ok(works.landCr > 0);
  assert.ok(works.landRate > 0);
  assert.ok(works.inrPerKg > 0);
});

test('Mac IGRS parser normalises agricultural rows and aggregates a mandal median', () => {
  const html = `<table><tr><th>Mandal</th><th>Village</th><th>Unit Rate (INR/acre)</th><th>Effective Date</th></tr>
    <tr><td>Madhira</td><td>Dendukuru</td><td>2,000,000</td><td>05/06/2026</td></tr>
    <tr><td>Madhira</td><td>Rayapatnam</td><td>3,000,000</td><td>05/06/2026</td></tr></table>`;
  const rows = parseIgrsHtml(html, { state: 'TG', district: 'Khammam', sourceUrl: 'https://registration.telangana.gov.in/' });
  const records = aggregateMandalMedians(rows);
  assert.equal(rows.length, 2);
  assert.equal(records[0].medianLakhPerAcre, 25);
  assert.equal(records[0].step, 'live');
});
