/**
 * Fail CI if Vercel share links or bypass headers are committed in tracked files.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const FORBIDDEN = [
  { name: 'Vercel share query param', re: /_vercel_share=[A-Za-z0-9]+/ },
  { name: 'Vercel protection bypass header value', re: /x-vercel-protection-bypass:\s*[A-Za-z0-9_-]{8,}/i },
];

const SKIP_GLOB = [
  'webapp/test/no-tracked-secrets.test.js',
  'webapp/e2e/preview-bypass.js',
  'webapp/api/_lib/site-health.js',
  'webapp/api/_lib/tiles.js',
  '.github/workflows/',
];

test('tracked files must not contain Vercel share or bypass secrets', () => {
  const hits = [];
  for (const { name, re } of FORBIDDEN) {
    const pat = re.source;
    let out = '';
    try {
      out = execSync(`git grep -E "${pat}" HEAD -- .`, { cwd: ROOT, encoding: 'utf8' });
    } catch {
      continue;
    }
    for (const line of out.split('\n').filter(Boolean)) {
      const file = line.split(':')[0];
      if (SKIP_GLOB.some((s) => file.includes(s))) continue;
      hits.push(`${file}: ${name}`);
    }
  }
  assert.equal(hits.length, 0, hits.join('\n') || 'ok');
});