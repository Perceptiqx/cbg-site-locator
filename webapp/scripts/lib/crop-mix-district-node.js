/** Node-only crop mix manifest IO and district audits. */
import fs from 'node:fs';
import path from 'node:path';
import { districtKeyFromPlace, resolveCropMixDistrict } from '../../src/lib/crop-mix-district.js';

export function readManifestFromWebRoot(webRoot) {
  return JSON.parse(fs.readFileSync(path.join(webRoot, 'public/data/crop_mix/manifest.json'), 'utf8'));
}

/** Catalog districts with no manifest file after alias resolution. */
export function listDistrictsWithoutCropFile(webRoot, manifest, districtCatalog) {
  const missing = [];
  for (const d of districtCatalog) {
    const { key, entry, missing: gap } = resolveCropMixDistrict(d.state, d.name, manifest);
    if (gap) {
      missing.push({ state: d.state, district: d.name, key, reason: 'no manifest entry or file' });
      continue;
    }
    const filePath = path.join(webRoot, 'public/data/crop_mix', entry.file);
    if (!fs.existsSync(filePath)) {
      missing.push({ state: d.state, district: d.name, key: entry.key, reason: 'manifest file missing on disk' });
    }
  }
  return missing.sort((a, b) => a.state.localeCompare(b.state) || a.district.localeCompare(b.district));
}

function labelFromManifestKey(key) {
  return key.replace(/^(ap|tg)_/, '').replace(/_/g, ' ');
}

export function validateManifestKeys(webRoot, manifest) {
  const bad = [];
  for (const row of manifest.districts || []) {
    const state = row.key.startsWith('tg_') ? 'Telangana' : 'Andhra Pradesh';
  const self = resolveCropMixDistrict(state, labelFromManifestKey(row.key), manifest);
    if (self.resolvedKey !== row.key) {
      bad.push({ manifestKey: row.key, resolvesTo: self.resolvedKey });
    }
    const filePath = path.join(webRoot, 'public/data/crop_mix', row.file);
    if (!fs.existsSync(filePath)) bad.push({ manifestKey: row.key, reason: 'file missing', file: row.file });
  }
  return bad;
}