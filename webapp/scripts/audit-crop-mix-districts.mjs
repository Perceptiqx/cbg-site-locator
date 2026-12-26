#!/usr/bin/env node
/** List catalog districts with no crop_mix manifest entry (AP+TG). */
import path from 'node:path';
import { fileURLToPath } from 'url';
import districts from '../api/_lib/districts.js';
import { readManifestFromWebRoot, listDistrictsWithoutCropFile, validateManifestKeys } from './lib/crop-mix-district-node.js';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = readManifestFromWebRoot(web);
const missing = listDistrictsWithoutCropFile(web, manifest, districts);
console.log(JSON.stringify({
  manifestEntries: manifest.districts?.length ?? 0,
  catalogDistricts: districts.length,
  manifestKeyErrors: validateManifestKeys(web, manifest),
  missingCount: missing.length,
  missing,
}, null, 2));