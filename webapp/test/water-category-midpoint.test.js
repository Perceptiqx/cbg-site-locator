/**
 * Proves 88→~84 water drop when GWRA category is missing (0.5 category factor → water ~50/100).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { waterAssessment, groundwaterEstimate } from '../src/estimation.js';
import { loadFixture } from './golden/load-fixture.js';
import { gwCategoryAt, setGwCategoryData } from '../src/gw-category.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('waterAssessment uses 0.5 category midpoint when GWRA category is absent', () => {
  const G = { n: 8, stress: 0.2, category: null };
  const w = waterAssessment(G, null, 400, { tpd: 15, waterPerTpd: 10 });
  assert.equal(Math.round(w.value * 100), 50);
  assert.equal(w.factors.find((f) => /category/i.test(f.label))?.known, false);
});

test('Kondapalli water part 84→50 when GWRA category object is missing (4 pt site score)', () => {
  const fix = loadFixture('Kondapalli');
  const gw = fix.live.gw || { stations: [] };
  setGwCategoryData(
    JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8')),
    JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8')),
  );
  const cat = gwCategoryAt(fix.lon, fix.lat, { live: null });
  const Gsafe = groundwaterEstimate({ ...gw, category: cat });
  const Gmiss = groundwaterEstimate({ ...gw, category: null });
  const wSafe = waterAssessment(Gsafe, cat, 400, { tpd: 15, waterPerTpd: 10 });
  const wMiss = waterAssessment(Gmiss, null, 400, { tpd: 15, waterPerTpd: 10 });
  assert.equal(Math.round(wSafe.value * 100), 84);
  assert.equal(Math.round(wMiss.value * 100), 50);
  const drop = Math.round((wSafe.value - wMiss.value) * 100 * 0.12);
  assert.equal(drop, 4);
});