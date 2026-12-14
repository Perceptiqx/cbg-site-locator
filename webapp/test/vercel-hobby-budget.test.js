/**
 * CI guard: Vercel Hobby allows at most 12 Serverless Functions.
 * Count only route files directly under webapp/api/ (exclude _lib/).
 * /api/config must use named GET only — a default Web Response export is
 * treated as Node (req,res), ignored, and times out at maxDuration.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../api');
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

test('/api/config uses named GET only (no default Web Response export)', () => {
  const src = fs.readFileSync(path.join(API_DIR, 'config.js'), 'utf8');
  assert.match(src, /export\s+async\s+function\s+GET\b/);
  assert.doesNotMatch(
    src,
    /^export\s+default\b/m,
    'default export returning Response is ignored as Node (req,res) and times out',
  );
});
