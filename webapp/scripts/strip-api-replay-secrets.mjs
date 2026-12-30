#!/usr/bin/env node
/** One-shot: strip share tokens, compact bodies, write api-replay JSON. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compactReplayBody, previewOriginFromEnv } from './compact-api-replay-body.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(HERE, '../test/golden/fixtures/api-replay');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['A', 'Kondapalli'];

for (const id of ids) {
  const p = path.join(DIR, `${id}.json`);
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  const origin = previewOriginFromEnv(data.previewUrl) || 'https://cbg-siting-atlas-d5h9f4wiu-perceptiqx.vercel.app';
  delete data.previewUrl;
  data.previewOrigin = origin.replace(/\/$/, '').replace(/^https:\/\/[^/]+/, (m) => m); // keep https://host only
  try {
    const u = new URL(origin || data.previewOrigin);
    data.previewOrigin = u.origin;
  } catch { /* keep */ }
  const entries = [];
  for (const e of data.entries || []) {
    if (e.k?.includes('_vercel_share')) continue;
    const body = compactReplayBody(e.k, e.body);
    if (body == null) continue;
    entries.push({ k: e.k, status: e.status ?? 200, body });
  }
  data.entries = entries.sort((a, b) => a.k.localeCompare(b.k));
  fs.writeFileSync(p, `${JSON.stringify(data)}\n`);
  console.log(`stripped+compacted ${id} → ${(fs.statSync(p).size / 1024).toFixed(0)} KiB, ${entries.length} entries`);
}