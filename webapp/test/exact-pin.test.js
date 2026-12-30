/**
 * Plot checks must be measured from the pin the user dropped, not from the centre of its 0.01° cell
 * (up to 0.76 km away). Each check here is followed from the URL the browser asks for to the verdict.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { coordCacheKey, pointFrom } from '../api/_lib/util.js';
import { GET as osmGET, _test as osmTest } from '../api/osm.js';
import { POST as routesPOST } from '../api/routes.js';
import { floodCacheKey, floodMetrics } from '../api/_lib/flood.js';
import { osmAroundFromApiBody } from '../src/live/osm-api-transform.js';
import { watercourseSetbackGate } from '../src/habitation.js';
import { roadAccessGate } from '../src/site-gates.js';
import { floodGate } from '../src/sitescore.js';

const PENUGANCHIPROLU = [80.24327, 16.88711];
const cellCentre = pt => pt.map(v => Math.round(v * 100) / 100);

let vite, client;
before(async () => {
  vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true } });
  const load = p => vite.ssrLoadModule(p);
  const [osm, env, landcover, livestock, industries, live] = await Promise.all(
    ['osm', 'env', 'landcover', 'livestock', 'industries'].map(n => load(`/src/live/${n}.js`)).concat(load('/src/live.js')));
  client = { ...osm, ...env, ...landcover, ...livestock, ...industries, live };
});
after(() => vite?.close());

async function withFetch(fn, body) {
  const real = globalThis.fetch;
  globalThis.fetch = fn;
  try { return await body(); } finally { globalThis.fetch = real; }
}
const offline = async () => { throw new Error('offline'); };

/** The first URL a browser lookup asks for. */
async function urlOf(lookup) {
  let first;
  await withFetch(async u => { first ??= new URL(String(u?.url || u), 'https://local'); return Response.json({ error: 'stop' }, { status: 400 }); },
    () => Promise.resolve().then(lookup).catch(() => {}));
  assert.ok(first, 'the lookup made no request');
  return first;
}

/** Browser URL → /api/osm on the committed map tiles, after the server has already answered for the cell centre. */
async function osmFor(pt) {
  const url = await urlOf(() => client.osmAround(pt));
  osmTest.reset();
  try {
    return await withFetch(offline, async () => {
      const [lon, lat] = cellCentre(pt), first = new URL(url);
      first.searchParams.set('lat', lat); first.searchParams.set('lon', lon);
      await osmGET(new Request(first));
      return osmAroundFromApiBody(await (await osmGET(new Request(url))).json());
    });
  } finally { osmTest.reset(); }
}

test('every lookup except land cover asks for the pin itself', async () => {
  const pt = PENUGANCHIPROLU;
  const lookups = {
    osm: () => client.osmAround(pt),
    livestock: () => client.livestockAround(pt),
    flood: () => client.flood(pt),
    soil: () => client.soil(pt),
    rain: () => client.rainfall(pt),
    industries: () => client.industryData('industries', pt, { state: 'Andhra Pradesh', district: 'NTR' }),
    utilities: () => client.industryData('industry-utilities', pt),
  };
  for (const [name, lookup] of Object.entries(lookups)) {
    const { searchParams: q } = await urlOf(lookup);
    assert.deepEqual([q.get('lat'), q.get('lon')], ['16.88711', '80.24327'], name);
  }
});

test('land cover still asks for the centre of the 0.01° cell', async () => {
  const { pathname, searchParams: q } = await urlOf(() => client.landStats(PENUGANCHIPROLU, { force: true }));
  assert.equal(pathname, '/api/landcover');
  assert.deepEqual([q.get('lat'), q.get('lon'), q.get('spatial')], ['16.89', '80.24', '1']);
});

test('server caches keep neighbouring pins apart, and repeat loads of one pin together', () => {
  const pt = PENUGANCHIPROLU, centre = cellCentre(pt);
  assert.notEqual(coordCacheKey(pt), coordCacheKey(centre));
  assert.notEqual(floodCacheKey(pt), floodCacheKey(centre));
  assert.equal(coordCacheKey(pt), coordCacheKey([80.243271, 16.887109]));
});

for (const c of [
  { name: 'Penuganchiprolu: the canal 0.08 km away fails the check', pt: PENUGANCHIPROLU, d: 0.08, fails: true },
  { name: '16.4953,80.6044: the canal is 0.14 km away, so the check does not fail', pt: [80.6044, 16.4953], d: 0.14, fails: false },
]) test(`canal check, ${c.name}`, async () => {
  const osm = await osmFor(c.pt);
  assert.equal(osm.water[0].d, c.d);
  assert.equal(watercourseSetbackGate({ osm }).status === 'fail', c.fails);
});

for (const c of [
  { name: 'pin A: highway inside 2 km', pt: [80.222448, 16.875506], d: 1.87, status: 'pass' },
  { name: 'Dendukuru: highway beyond 2 km', pt: [80.40102, 16.912078], d: 2.08, status: 'review' },
]) test(`road check, ${c.name}`, async () => {
  const gate = roadAccessGate({}, await osmFor(c.pt));
  assert.equal(gate.km, c.d);
  assert.equal(gate.status, c.status);
});

test('flood check: water at the pin is seen even when the cell centre is dry', async () => {
  const pt = PENUGANCHIPROLU, res = 0.0003, n = 200;
  const w = pt[0] - (n / 2) * res, north = pt[1] + (n / 2) * res;
  const grid = value => ({
    w, n: north, res, resY: res, W: n, H: n,
    data: Array.from({ length: n * n }, (_, i) => value(w + (i % n + 0.5) * res, north - (Math.floor(i / n) + 0.5) * res)),
  });
  const pond = (lon, lat) => Math.hypot(lon - pt[0], lat - pt[1]) < 0.001;
  const occurrence = grid((lon, lat) => (pond(lon, lat) ? 90 : 0)), dem = grid((lon, lat) => (pond(lon, lat) ? 40 : 50));
  const status = at => floodGate(floodMetrics(at, occurrence, dem)).status;
  assert.equal(status(pointFrom(await urlOf(() => client.flood(pt)))), 'fail');
  assert.notEqual(status(cellCentre(pt)), 'fail');
});

test('road distances: a neighbour in the same cell never supplies the answer', async () => {
  const ask = async origin => (await (await routesPOST(new Request('https://local/api/routes', {
    method: 'POST', body: JSON.stringify({ origin, destinations: [{ id: 'gas', at: [80.35, 16.95] }] }),
  }))).json()).routes[0].roadKm;
  await withFetch(offline, async () => {
    const centre = await ask(cellCentre(PENUGANCHIPROLU)), pin = await ask(PENUGANCHIPROLU);
    assert.notEqual(pin, centre);
    assert.equal(await ask(PENUGANCHIPROLU), pin);
  });
});
