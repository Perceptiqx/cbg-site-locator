import test from 'node:test';
import assert from 'node:assert/strict';
import { healthReport, REF_PINS } from '../api/_lib/site-health.js';
import { sourcePanelLabel } from '../src/analysis-progress.js';

test('REF_PINS A/B/C coordinates match the DoD pins', () => {
  assert.equal(REF_PINS.A.lat, 16.883371);
  assert.equal(REF_PINS.A.lon, 80.249547);
  assert.ok(REF_PINS.B.lat > 16.9);
  assert.ok(REF_PINS.C.lat < 17);
});

test('/api/config?health=1 report covers three pins and critical snapshots', () => {
  const r = healthReport();
  assert.equal(r.pins.length, 3);
  assert.ok(r.sources.some(s => s.id === 'gobardhan'));
  assert.ok(r.sources.some(s => s.id === 'apiic_utilities'));
  assert.ok(r.sources.some(s => s.id === 'land_values'));
  assert.equal(typeof r.ok, 'boolean');
  assert.equal(r.model, '8.8.1');
});

test('/api/config?health=1&live=1 records status, latency, value and step for every pin/source', async () => {
  const r = await healthReport({
    live: true,
    probe: async spec => ({
      httpStatus: 200,
      latencyMs: 7,
      value: { source: spec.id },
      step: spec.id === 'apiic' ? 'estimate' : 'live',
    }),
  });
  assert.deepEqual(r.live.counts, { live: 18, estimate: 3, error: 0, snapshot: 0, 'timed out': 0 });
  assert.equal(r.ok, true);
  for (const pin of r.pins) {
    for (const id of ['groundwater', 'landcover', 'roads', 'routes', 'soil', 'flood', 'apiic']) {
      assert.equal(pin.parameters[id].httpStatus, 200);
      assert.equal(typeof pin.parameters[id].latencyMs, 'number');
      assert.ok(pin.parameters[id].value);
      assert.match(pin.parameters[id].step, /live|estimate|error|timed out|snapshot/);
    }
  }
});

test('source panel never says No usable answer when stations exist', () => {
  assert.doesNotMatch(sourcePanelLabel({ status: 'partial', stationCount: 15, stations: 15, message: 'No usable answer' }), /No usable answer/i);
  assert.match(sourcePanelLabel({ status: 'snapshot', snapshotDate: '2026-12-08' }), /snapshot/);
  assert.match(sourcePanelLabel({ status: 'estimated', message: 'district prior' }), /estimated/);
});
