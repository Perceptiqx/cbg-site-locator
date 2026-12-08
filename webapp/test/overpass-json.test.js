import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyOverpassBody, livestockQuery, industryQuery, _test } from '../api/osm.js';

const headers = ct => ({ get: k => (String(k).toLowerCase() === 'content-type' ? ct : null) });

test('livestock and industry Overpass queries use a 25 s timeout', () => {
  assert.match(livestockQuery([80.4, 16.9]), /\[timeout:25\]/);
  assert.match(industryQuery([80.4, 16.9]), /\[timeout:25\]/);
});

test('XML body is classified as provider_busy without throwing on JSON.parse', () => {
  const r = { ok: true, headers: headers('text/html') };
  const out = classifyOverpassBody(r, '<html><body>Gateway timeout</body></html>');
  assert.equal(out.busy, true);
  assert.match(out.error, /provider_busy/);
  assert.match(out.error, /Gateway timeout/);
});

test('JSON body parses elements', () => {
  const r = { ok: true, headers: headers('application/json') };
  const out = classifyOverpassBody(r, JSON.stringify({ elements: [{ type: 'node', id: 1 }] }));
  assert.equal(out.busy, false);
  assert.equal(out.data.elements.length, 1);
});

test('XML from mirror 1 and JSON from mirror 2 → success', async () => {
  _test.reset();
  const real = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async () => {
    n += 1;
    if (n === 1) return { ok: true, headers: headers('text/html'), text: async () => '<?xml version="1.0"?><osm>error</osm>' };
    return { ok: true, headers: headers('application/json'), text: async () => JSON.stringify({ elements: [{ type: 'node', id: 9, lat: 16.9, lon: 80.4, tags: { power: 'substation' } }] }) };
  };
  try {
    const out = await _test.overpass('[out:json][timeout:22];node(1);out;', 0, 'power', [80.4, 16.9]);
    assert.equal(out.data.elements.length, 1);
    assert.ok(n >= 2);
  } finally { globalThis.fetch = real; }
});

test('all XML → provider busy, retry', async () => {
  _test.reset();
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, headers: headers('application/xml'), text: async () => '<remark>rate limited</remark>' });
  try {
    await assert.rejects(() => _test.overpass('[out:json][timeout:22];node(1);out;', 0, 'power', [80.4, 16.9]), /provider busy, retry/);
  } finally { globalThis.fetch = real; }
});
