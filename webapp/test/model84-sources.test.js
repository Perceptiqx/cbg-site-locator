import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceState, sourcePanelLabel } from '../src/analysis-progress.js';
import { isApiicHost } from '../api/_lib/apiic-fetch.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Model 8.4: groundwater-shaped payload with stations and no errors is Ready', () => {
  const value = {
    stationCount: 15,
    errors: [],
    sources: [
      { code: 'CGWB', status: 'updated', stations: 8, newestReading: '2026-12-01' },
      { code: 'TGGWD', status: 'updated', stations: 7, newestReading: '2026-12-02' },
    ],
  };
  assert.equal(sourceState(value), 'ready');
  assert.match(sourcePanelLabel(value.sources[0]), /live/);
});

test('Model 8.4: source panel labels live / snapshot / unavailable', () => {
  assert.match(sourcePanelLabel({ status: 'updated', stations: 12, newestReading: '2026-11-30' }), /live/);
  assert.match(sourcePanelLabel({ status: 'snapshot', snapshotDate: '2026-12-08' }), /snapshot \(2026-12-08\)/);
  assert.match(sourcePanelLabel({ status: 'unavailable', message: 'TLS failed' }), /unavailable \(TLS failed\)/);
});

test('Model 8.4: APIIC host guard and snapshot files exist', () => {
  assert.equal(isApiicHost('https://gisviewer.apiic.in/geoserver/apiic/ows'), true);
  assert.equal(isApiicHost('https://example.com'), false);
  const apiic = JSON.parse(readFileSync(path.join(root, 'public/data/snapshots/apiic_utilities.json'), 'utf8'));
  const ocmms = JSON.parse(readFileSync(path.join(root, 'public/data/snapshots/ocmms.json'), 'utf8'));
  assert.equal(apiic.version, 1);
  assert.ok(apiic.snapshotDate);
  assert.equal(ocmms.version, 1);
  assert.ok(ocmms.snapshotDate);
  assert.match(readFileSync(path.join(root, 'api/_lib/apiic-ca.js'), 'utf8'), /BEGIN CERTIFICATE/);
});

test('Model 8.4: README documents DATA_GOV_API_KEY', () => {
  assert.match(readFileSync(path.join(root, 'README.md'), 'utf8'), /DATA_GOV_API_KEY/);
});
