import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLabel, dataDatesFromLive } from '../src/build-info.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GW = JSON.parse(fs.readFileSync(path.join(HERE, '../public/data/snapshots/gw_wells_ap_tg.json'), 'utf8'));

test('footer dates use real snapshot asOf when live carries gwWellsSnap', () => {
  const live = { gwWellsSnap: { fromSnapshot: true, stations: [], asOf: GW.asOf || GW.harvest?.builtAt } };
  const dates = dataDatesFromLive(live);
  assert.ok(dates.some((d) => /^wells \d{4}-\d{2}-\d{2}$/.test(d)), dates.join('|'));
  const label = buildLabel(dates);
  assert.match(label, /Data as of wells/);
});