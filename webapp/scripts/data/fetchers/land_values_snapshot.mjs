#!/usr/bin/env node
/**
 * Mac-only plant / Napier land-value snapshot fetcher (Model 8.5).
 *
 * Cloud agents and Vercel cannot reliably reach district registration / 1acre /
 * Magicbricks scrape endpoints. Run on the user's Mac and commit the dated JSON:
 *
 *   node scripts/data/fetchers/land_values_snapshot.mjs \
 *     --district NTR --district Krishna --district Khammam
 *
 * Output: public/data/snapshots/land_values.json
 * Until a Mac run lands, /api/health treats land_values as optional and scoring
 * uses project_cost_priors.landLakhPerAcre as a regional estimate.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../../public/data/snapshots/land_values.json');

function args() {
  const districts = [];
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] === '--district' && process.argv[i + 1]) districts.push(process.argv[++i]);
  }
  return { districts: districts.length ? districts : ['NTR', 'Krishna', 'Khammam'] };
}

/** Placeholder harvest — replace with live portal calls on the Mac. */
export async function fetchLandValuesSnapshot({ districts = ['NTR', 'Krishna', 'Khammam'] } = {}) {
  const asOf = new Date().toISOString();
  return {
    schema: 1,
    asOf,
    status: 'scaffold',
    source: 'Mac fetcher scaffold — replace with registration / listing harvest',
    note: 'Cloud cannot run this fetcher. Commit a dated snapshot from the user Mac before relying on live land prices.',
    districts: districts.map(d => ({
      district: d,
      plantLandLakhPerAcre: null,
      napierLeaseInrPerAcreYr: null,
      step: 'estimate',
      method: 'Use feedstock_library project_cost_priors / farm-defaults until Mac snapshot exists',
    })),
    records: [],
  };
}

async function main() {
  const { districts } = args();
  const snap = await fetchLandValuesSnapshot({ districts });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(snap, null, 2) + '\n');
  console.log(`Wrote ${OUT} (${snap.districts.length} districts, status=${snap.status})`);
  console.log('NOTE: This is a scaffold. Re-run on a Mac with portal access to fill values.');
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exit(1); });
