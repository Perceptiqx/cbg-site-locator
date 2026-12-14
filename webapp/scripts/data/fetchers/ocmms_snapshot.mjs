#!/usr/bin/env node
// Local Mac fetcher for OCMMS consent tables (often blocked from Vercel).
// Usage: node scripts/data/fetchers/ocmms_snapshot.mjs --state "Andhra Pradesh" --district "NTR"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../../public/data/snapshots/ocmms.json');
const HOSTS = ['https://ocmms.nic.in', 'https://www.ocmms.nic.in'];

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

function parseTables(html) {
  const tables = [];
  const re = /<table[\s\S]*?<\/table>/gi;
  for (const block of html.match(re) || []) {
    const rows = [...block.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map(m => [...m[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => c[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()));
    const hi = rows.findIndex(r => r.length >= 3 && r.some(c => /industry|name|address|consent/i.test(c)));
    if (hi < 0) continue;
    const header = rows[hi];
    for (const row of rows.slice(hi + 1)) if (row.length >= header.length) tables.push(Object.fromEntries(header.map((h, i) => [h, row[i]])));
  }
  return tables;
}

export async function fetchOcmmsSnapshot({ state, district, fetchImpl = fetch } = {}) {
  if (!state || !district) throw new Error('state and district required');
  const q = new URLSearchParams({
    application: 'totalApp',
    district: district.toUpperCase(),
    state,
    status: 'consent',
    yearFrom: '2014',
    yearTo: String(new Date().getUTCFullYear()),
  });
  let last;
  for (const host of HOSTS) {
    try {
      const r = await fetchImpl(`${host}/OCMMS_NEW/getData.action?${q}`, { headers: { accept: 'text/html' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const html = await r.text();
      const records = parseTables(html);
      if (!records.length) throw new Error('No validated industry table returned');
      return { host, records };
    } catch (e) { last = e; }
  }
  throw new Error(`OCMMS unavailable: ${last?.message || last}`);
}

async function main() {
  const state = arg('state', 'Andhra Pradesh');
  const district = arg('district', 'NTR');
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { version: 1, districts: {}, records: [] };
  const { host, records } = await fetchOcmmsSnapshot({ state, district });
  const snapshotDate = new Date().toISOString().slice(0, 10);
  const key = `${state}|${district}`;
  const districts = { ...(prev.districts || {}), [key]: { state, district, host, count: records.length, snapshotDate } };
  const merged = [
    ...(prev.records || []).filter(r => !(r._state === state && r._district === district)),
    ...records.map(r => ({ ...r, _state: state, _district: district })),
  ];
  const out = {
    version: 1,
    source: 'OCMMS public consent report',
    sourceUrl: `${host}/OCMMS_NEW/deshboard.jsp`,
    snapshotDate,
    notes: [
      'Refreshed locally; commit this file for Vercel to serve when live OCMMS is blocked.',
      `Latest district: ${state} / ${district} (${records.length} rows).`,
    ],
    districts,
    records: merged,
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`Wrote ${OUT} · ${records.length} rows for ${key}`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('ocmms_snapshot.mjs')) {
  main().catch(e => { console.error(e.message || e); process.exit(1); });
}
