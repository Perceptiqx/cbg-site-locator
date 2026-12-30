import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('pruneStaleBuildingTiles removes non-required and legacy point tiles', async () => {
  const { pruneStaleBuildingTiles } = await import('../scripts/build-open-buildings-bitmap.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-out-'));
  const required = new Set(['1_1']);
  fs.writeFileSync(path.join(dir, 'index.json'), '{}');
  fs.writeFileSync(path.join(dir, '99_99.json'), JSON.stringify({ count: 12 }));
  fs.writeFileSync(path.join(dir, '1_1.json'), JSON.stringify({
    tileId: '1_1', nx: 10, ny: 10, cellM: 50, bitsAny: 'AA==', bitsCluster: 'AA==',
  }));
  const { removed } = pruneStaleBuildingTiles(required, dir);
  assert.equal(removed, 1);
  assert.ok(fs.existsSync(path.join(dir, '1_1.json')));
  assert.ok(!fs.existsSync(path.join(dir, '99_99.json')));
  assert.ok(fs.existsSync(path.join(dir, 'index.json')));
  fs.rmSync(dir, { recursive: true });
});