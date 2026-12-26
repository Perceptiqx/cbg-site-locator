#!/usr/bin/env node
/** List catalog districts with no crop_mix manifest entry (AP+TG). */
import path from 'node:path';
import { fileURLToPath } from 'url';
import districts from '../api/_lib/districts.js';
import { readManifestFromWebRoot, listDistrictsWithoutCropFile } from '../src/lib/crop-mix-district.js';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = readManifestFromWebRoot(web);
const missing = listDistrictsWithoutCropFile(web, manifest, districts);
console.log(JSON.stringify({
  manifestEntries: manifest.districts?.length ?? 0,
  catalogDistricts: districts.length,
  missingCount: missing.length,
  missing,
}, null, 2));