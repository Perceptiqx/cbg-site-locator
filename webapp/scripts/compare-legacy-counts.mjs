#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { loadAptgPolygon, tilesForBuildCoverage } from './lib/aptg-coverage.mjs';
import { compareCountDirs } from './lib/open-buildings-stream.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LEGACY = path.resolve(HERE, '../.open-buildings-counts-legacy-contaminated');
const MERGED = path.resolve(HERE, '../.open-buildings-counts');
const OUT = path.join(HERE, 'data/legacy-counts-diff.json');

const required = tilesForBuildCoverage(loadAptgPolygon(2));
const report = compareCountDirs(required, LEGACY, MERGED);
const payload = {
  builtAt: new Date().toISOString(),
  requiredTiles: required.length,
  legacyFiles: fs.existsSync(LEGACY) ? fs.readdirSync(LEGACY).filter((f) => f.endsWith('.counts.gz')).length : 0,
  mergedFiles: fs.existsSync(MERGED) ? fs.readdirSync(MERGED).filter((f) => f.endsWith('.counts.gz')).length : 0,
  ...report,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(payload, null, 2));
console.log(JSON.stringify(payload, null, 2));