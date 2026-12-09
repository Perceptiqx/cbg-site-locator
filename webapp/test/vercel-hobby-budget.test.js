/**
 * CI guard: Vercel Hobby allows at most 12 Serverless Functions.
 * Count only route files directly under webapp/api/ (exclude _lib/).
 * Also: /api/config must stay a light NFT graph (no geotiff/osm/tiles).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_DIR = path.join(ROOT, 'api');
const HOBBY_MAX = 12;

test(`webapp/api has at most ${HOBBY_MAX} route files (Hobby serverless cap)`, () => {
  const routes = fs.readdirSync(API_DIR).filter(f => f.endsWith('.js'));
  assert.ok(
    routes.length <= HOBBY_MAX,
    `Hobby cap exceeded: ${routes.length} route files in api/ (max ${HOBBY_MAX}): ${routes.sort().join(', ')}`,
  );
  assert.ok(!routes.includes('health.js'), 'api/health.js must not exist — use /api/config?health=1');
  assert.ok(routes.includes('config.js'), 'api/config.js required (serves ?health=1)');
});

test('/api/config NFT graph stays free of geotiff/osm/landcover/tiles', async () => {
  const result = await esbuild.build({
    absWorkingDir: ROOT,
    entryPoints: ['api/config.js'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    metafile: true,
    packages: 'bundle',
    logLevel: 'silent',
  });
  const inputs = Object.keys(result.metafile.inputs);
  const heavy = inputs.filter(i => /geotiff|landcover\.js|groundwater\.js|\/osm\.js|industries\.js|tiles\.js/.test(i));
  assert.deepEqual(heavy, [], `config bundle pulled heavy modules: ${heavy.join(', ')}`);
  assert.ok(result.outputFiles[0].contents.length < 200_000, 'config bundle unexpectedly large');
});

test('/api/config uses named GET only (no default Web Response export)', () => {
  const src = fs.readFileSync(path.join(API_DIR, 'config.js'), 'utf8');
  assert.match(src, /export\s+async\s+function\s+GET\b/);
  assert.doesNotMatch(
    src,
    /^export\s+default\b/m,
    'default export returning Response is ignored as Node (req,res) and times out',
  );
});
