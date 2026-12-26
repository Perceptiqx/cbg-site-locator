import test from 'node:test';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/verify-buildings-index.mjs');

test('verify-buildings-index passes on committed bitmap tiles', () => {
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(r.stderr || r.stdout || `exit ${r.status}`);
  }
  const out = JSON.parse(r.stdout.trim());
  if (!out.ok) throw new Error(JSON.stringify(out));
});