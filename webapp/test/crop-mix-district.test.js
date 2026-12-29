import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import districts from '../api/_lib/districts.js';
import { districtKeyFromPlace, resolveCropMixDistrict } from '../src/lib/crop-mix-district.js';
import { readManifestFromWebRoot, listDistrictsWithoutCropFile, validateManifestKeys } from '../scripts/lib/crop-mix-district-node.js';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = readManifestFromWebRoot(WEB);

test('every manifest key resolves to itself', () => {
  const errs = validateManifestKeys(WEB, manifest);
  assert.equal(errs.length, 0, errs.map((e) => JSON.stringify(e)).join('\n'));
});

test('ysr kadapa alias does not redirect away from ap_ysr_kadapa', () => {
  const r = resolveCropMixDistrict('Andhra Pradesh', 'YSR Kadapa', manifest);
  assert.equal(r.resolvedKey, 'ap_ysr_kadapa');
  assert.equal(r.missing, false);
});

test('guntur district resolves to ap_guntur file', () => {
  const r = resolveCropMixDistrict('Andhra Pradesh', 'Guntur District', manifest);
  assert.equal(r.resolvedKey, 'ap_guntur');
  assert.equal(r.missing, false);
});

test('all catalog district names resolve to file or stated gap', () => {
  const missing = listDistrictsWithoutCropFile(WEB, manifest, districts);
  const variants = [];
  for (const d of districts) {
    variants.push([d.state, d.name]);
    variants.push([d.state, `${d.name} District`]);
  }
  for (const [state, name] of variants) {
    const { key, entry, missing: gap } = resolveCropMixDistrict(state, name, manifest);
    const inMissing = missing.some((m) => m.key === key);
    if (gap) assert.ok(inMissing, `${name} -> ${key} should be listed as gap`);
    else {
      const fp = path.join(WEB, 'public/data/crop_mix', entry.file);
      assert.ok(fs.existsSync(fp), fp);
    }
  }
});