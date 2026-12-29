import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FEAS = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/feasibility.js'),
  'utf8',
);

test('site-data-refresh keeps last settled score visible while sources reload', () => {
  assert.match(FEAS, /paintHeldAssessment/);
  assert.match(FEAS, /holdAssessment/);
  const i = FEAS.indexOf('if (!scoreInputsReady');
  const block = FEAS.slice(i, FEAS.indexOf('if (!cropMixReady', i));
  assert.match(block, /if \(lastA\)[\s\S]*paintHeldAssessment/);
  assert.ok(block.indexOf('paintHeldAssessment') < block.indexOf('paintChecking'));
});