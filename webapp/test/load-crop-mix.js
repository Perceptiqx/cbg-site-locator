/** Inject crop_mix_ap_tg.json for Node tests / golden harness. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setCropMixData } from '../src/crop-mix.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(HERE, '../public/data/crop_mix_ap_tg.json');

export function injectCropMix() {
  if (!fs.existsSync(FILE)) return null;
  const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  setCropMixData(data);
  return data;
}

injectCropMix();
