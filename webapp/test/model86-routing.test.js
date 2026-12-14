/**
 * Model 8.6 §5 — ORS → OSRM → straight×1.35; 30d cache; source+step on every row.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { POST, _test as routesTest } from '../api/routes.js';

test('8.6 straight×1.35 estimate records step estimate', () => {
  const routes = routesTest.estimateRoutes([80.25, 16.88], [{ id: 'a', at: [80.30, 16.90] }]);
  assert.equal(routes[0].step, 'estimate');
  assert.equal(routes[0].routingEngine, 'straight×1.35');
  assert.ok(routes[0].roadKm > 0);
  assert.equal(routesTest.STRAIGHT_FACTOR, 1.35);
  assert.equal(routesTest.CACHE_MS, 30 * 864e5);
});

test('8.6 routes POST falls through to estimate when routers fail; shows source', async () => {
  routesTest.reset();
  const prev = process.env.ORS_API_KEY;
  delete process.env.ORS_API_KEY;
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    const r = await POST(new Request('https://atlas.test/api/routes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        origin: [80.25, 16.88],
        destinations: [{ id: 'mill', at: [80.30, 16.90] }],
      }),
    }));
    const j = await r.json();
    assert.equal(r.status, 200);
    assert.equal(j.step, 'estimate');
    assert.match(j.source, /1\.35|estimate/i);
    assert.equal(j.routingEngine, 'straight×1.35');
    assert.equal(j.routes[0].step, 'estimate');
    assert.ok(j.fallbackNote);
  } finally {
    globalThis.fetch = fetch;
    if (prev !== undefined) process.env.ORS_API_KEY = prev;
    else delete process.env.ORS_API_KEY;
    routesTest.reset();
  }
});

test('8.6 routes prefer OSRM when ORS key missing and OSRM ok', async () => {
  routesTest.reset();
  const prev = process.env.ORS_API_KEY;
  delete process.env.ORS_API_KEY;
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({
    code: 'Ok',
    distances: [[0, 5500]],
    durations: [[0, 600]],
    sources: [{ distance: 10 }],
    destinations: [{ distance: 20 }],
  });
  try {
    const r = await POST(new Request('https://atlas.test/api/routes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        origin: [80.25, 16.88],
        destinations: [{ id: 'mill', at: [80.30, 16.90] }],
      }),
    }));
    const j = await r.json();
    assert.equal(j.routingEngine, 'OSRM');
    assert.equal(j.step, 'live');
    assert.equal(j.routes[0].step, 'live');
    assert.ok(Number.isFinite(j.routes[0].roadKm));
  } finally {
    globalThis.fetch = fetch;
    if (prev !== undefined) process.env.ORS_API_KEY = prev;
    else delete process.env.ORS_API_KEY;
    routesTest.reset();
  }
});

test('8.6 routes prefer ORS when key present', async () => {
  routesTest.reset();
  process.env.ORS_API_KEY = 'test-key';
  const fetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('openrouteservice')) {
      return Response.json({ distances: [[5.5]], durations: [[600]] });
    }
    throw new Error('should not hit OSRM');
  };
  try {
    const r = await POST(new Request('https://atlas.test/api/routes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        origin: [80.25, 16.88],
        destinations: [{ id: 'mill', at: [80.30, 16.90] }],
      }),
    }));
    const j = await r.json();
    assert.equal(j.routingEngine, 'ORS');
    assert.equal(j.step, 'live');
    assert.equal(j.routes[0].roadKm, 5.5);
  } finally {
    globalThis.fetch = fetch;
    delete process.env.ORS_API_KEY;
    routesTest.reset();
  }
});

test('8.6 30-day cache returns cached:true', async () => {
  routesTest.reset();
  delete process.env.ORS_API_KEY;
  const fetch = globalThis.fetch;
  let hits = 0;
  globalThis.fetch = async () => {
    hits += 1;
    return Response.json({
      code: 'Ok', distances: [[0, 4000]], durations: [[0, 400]],
      sources: [{ distance: 5 }], destinations: [{ distance: 5 }],
    });
  };
  const body = {
    origin: [80.25, 16.88],
    destinations: [{ id: 'x', at: [80.28, 16.89] }],
  };
  try {
    const a = await (await POST(new Request('https://atlas.test/api/routes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))).json();
    const b = await (await POST(new Request('https://atlas.test/api/routes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))).json();
    assert.equal(hits, 1);
    assert.equal(a.cached, undefined);
    assert.equal(b.cached, true);
  } finally {
    globalThis.fetch = fetch;
    routesTest.reset();
  }
});
