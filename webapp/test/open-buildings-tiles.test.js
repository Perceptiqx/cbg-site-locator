import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

test('loadOpenBuildingsNear: buildings index load failure → pending', async () => {
  const { loadOpenBuildingsNear, resetOpenBuildingsTileCache } = await import('../src/open-buildings-tiles.js');
  resetOpenBuildingsTileCache();
  const fetchMock = mock.fn(async () => ({ ok: false, status: 503 }));
  mock.method(globalThis, 'fetch', fetchMock);
  try {
    const r = await loadOpenBuildingsNear([80.40102, 16.912078]);
    assert.equal(r.pending, true);
    assert.match(r.error || '', /index unavailable/i);
    assert.equal(r.setback, undefined);
  } finally {
    mock.restoreAll();
    resetOpenBuildingsTileCache();
  }
});

test('loadOpenBuildingsNear: tile fetch failure → pending setback', async () => {
  const { loadOpenBuildingsNear, resetOpenBuildingsTileCache } = await import('../src/open-buildings-tiles.js');
  resetOpenBuildingsTileCache();
  const pinTile = '5208_2138';
  const index = { tiles: [{ id: pinTile, status: 'present' }] };
  const fetchMock = mock.fn(async (url) => {
    const u = String(url);
    if (u.includes('index.json')) return { ok: true, json: async () => index };
    return { ok: false, status: 404 };
  });
  mock.method(globalThis, 'fetch', fetchMock);
  try {
    const r = await loadOpenBuildingsNear([80.40102, 16.912078], { padTiles: 0 });
    assert.equal(r.pending, true);
    assert.equal(r.setback?.status, 'pending');
  } finally {
    mock.restoreAll();
    resetOpenBuildingsTileCache();
  }
});

test('loadOpenBuildingsNear: tile JSON parse error → pending', async () => {
  const { loadOpenBuildingsNear, resetOpenBuildingsTileCache } = await import('../src/open-buildings-tiles.js');
  resetOpenBuildingsTileCache();
  const pinTile = '5208_2138';
  const index = { tiles: [{ id: pinTile, status: 'present' }] };
  const fetchMock = mock.fn(async (url) => {
    const u = String(url);
    if (u.includes('index.json')) return { ok: true, json: async () => index };
    return { ok: true, json: async () => { throw new SyntaxError('bad json'); } };
  });
  mock.method(globalThis, 'fetch', fetchMock);
  try {
    const r = await loadOpenBuildingsNear([80.40102, 16.912078], { padTiles: 0 });
    assert.equal(r.pending, true);
    assert.equal(r.setback?.status, 'pending');
  } finally {
    mock.restoreAll();
    resetOpenBuildingsTileCache();
  }
});