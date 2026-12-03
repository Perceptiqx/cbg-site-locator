#!/usr/bin/env node
// Shared data pipeline runner for CBG Atlas Model 8.1.
//   node scripts/data/run.mjs --cadence live
//   node scripts/data/run.mjs --cadence monthly
//   node scripts/data/run.mjs --cadence heavy
//   node scripts/data/run.mjs --cadence all
//   node scripts/data/run.mjs --datasets gobardhan,cgd_stations --seed-from-local
import fs from 'node:fs';
import path from 'node:path';
import { DATASETS, CADENCE_DATASETS, SNAPSHOTS_DIR, GRIDS_DIR, MANIFEST_PATH } from './lib/config.mjs';
import { ensureDir, sha256, writeSnapshotAtomic, writeGzipTileAtomic } from './lib/io.mjs';
import { loadManifest, saveManifest, buildManifestEntry, upsertManifestDataset } from './lib/manifest.mjs';
import { fetchGobardhan } from './fetchers/gobardhan.mjs';
import { fetchCgdStations } from './fetchers/cgd_stations.mjs';
import { fetchGaStationAbsorption } from './fetchers/ga_station_absorption.mjs';
import { fetchSettlements } from './fetchers/settlements.mjs';
import { fetchBuildings } from './fetchers/buildings.mjs';
import { fetchCroplandIrrigation } from './fetchers/cropland_irrigation.mjs';
import { fetchWaterways } from './fetchers/waterways.mjs';
import { fetchPowerAssets } from './fetchers/power_assets.mjs';
import { fetchLivestock } from './fetchers/livestock.mjs';
import { fetchPolicy } from './fetchers/policy.mjs';

const RUNNERS = {
  gobardhan: opts => fetchGobardhan(opts),
  cgd_stations: opts => fetchCgdStations(opts),
  ga_station_absorption: opts => fetchGaStationAbsorption(opts),
  settlements: opts => fetchSettlements(opts),
  buildings: opts => fetchBuildings(opts),
  cropland_irrigation: opts => fetchCroplandIrrigation(opts),
  waterways: opts => fetchWaterways(opts),
  power_assets: opts => fetchPowerAssets(opts),
  livestock: opts => fetchLivestock(opts),
  policy: opts => fetchPolicy(opts),
};

export function parseCliArgs(argv = process.argv.slice(2)) {
  const opts = { cadence: 'live', datasets: null, seedLocal: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--cadence' && argv[i + 1]) opts.cadence = argv[++i];
    else if (a.startsWith('--cadence=')) opts.cadence = a.split('=')[1];
    else if (a === '--datasets' && argv[i + 1]) opts.datasets = argv[++i].split(',').map(s => s.trim()).filter(Boolean);
    else if (a.startsWith('--datasets=')) opts.datasets = a.split('=')[1].split(',').map(s => s.trim()).filter(Boolean);
    else if (a === '--seed-from-local') opts.seedLocal = true;
    else if (a === '--dry-run') opts.dryRun = true;
  }
  return opts;
}

export async function runPipeline({ cadence = 'live', datasets = null, seedLocal = false, dryRun = false, fetchImpl = fetch, manifestPath = MANIFEST_PATH, snapshotsDir = SNAPSHOTS_DIR, gridsDir = GRIDS_DIR } = {}) {
  const list = datasets?.length ? datasets : (CADENCE_DATASETS[cadence] || CADENCE_DATASETS.live);
  let manifest = loadManifest(manifestPath);
  const context = { gobardhanSnapshot: null, cgdSnapshot: null };
  const summary = [];

  for (const id of list) {
    const meta = DATASETS[id];
    const fn = RUNNERS[id];
    if (!meta || !fn) throw new Error(`Unknown dataset: ${id}`);

    const res = await fn({ seedLocal, fetchImpl, snapshotsDir, gridsDir, ...context });
    if (id === 'gobardhan' && res.snapshot) context.gobardhanSnapshot = res.snapshot;
    if (id === 'cgd_stations' && res.snapshot) context.cgdSnapshot = res.snapshot;

    let checksum = sha256(`${id}:${res.records}:${res.fetchedAt}`);
    let tiles = undefined;

    if (meta.storage === 'snapshot') {
      const outPath = path.join(snapshotsDir, `${id}.json`);
      if (!dryRun && !res.retainExisting && res.snapshot) {
        checksum = writeSnapshotAtomic(outPath, res.snapshot);
      } else if (fs.existsSync(outPath)) {
        checksum = sha256(fs.readFileSync(outPath));
      }
    } else {
      const tileDir = path.join(gridsDir, id);
      ensureDir(tileDir);
      const hashes = [];
      if (res.tileMap instanceof Map && res.tileMap.size > 0) {
        tiles = res.tileMap.size;
        for (const [tid, payload] of [...res.tileMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
          const outTile = path.join(tileDir, `${tid}.json.gz`);
          const h = dryRun ? sha256(payload) : writeGzipTileAtomic(outTile, payload);
          hashes.push(`${tid}:${h}`);
        }
        checksum = sha256(hashes.join('|'));
      } else {
        const existingFiles = fs.existsSync(tileDir) ? fs.readdirSync(tileDir).filter(f => f.endsWith('.json.gz')).sort() : [];
        tiles = existingFiles.length;
        checksum = existingFiles.length
          ? sha256(existingFiles.map(f => `${f}:${sha256(fs.readFileSync(path.join(tileDir, f)))}`).join('|'))
          : sha256(`empty:${id}:${res.fetchedAt}`);
      }
    }

    const entry = buildManifestEntry({
      dataset: id,
      sourceUrl: res.sourceUrl || meta.sourceUrl,
      licence: meta.licence,
      fetchedAt: res.fetchedAt,
      records: res.records || 0,
      checksum,
      status: res.status || 'ok',
      cadence: meta.cadence,
      storage: meta.storage,
      path: meta.path,
      tiles,
      notes: res.notes || undefined,
    });
    manifest = upsertManifestDataset(manifest, entry);
    summary.push(entry);
  }

  if (!dryRun) saveManifest(manifest, manifestPath);
  return { manifest, summary };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseCliArgs();
  runPipeline(opts)
    .then(({ summary }) => {
      for (const s of summary) {
        console.log(`  ${s.dataset.padEnd(24)} ${s.status.padEnd(8)} ${String(s.records).padStart(7)} records${s.tiles != null ? ` · ${s.tiles} tiles` : ''}${s.notes ? ` · ${s.notes}` : ''}`);
      }
    })
    .catch(err => {
      console.error(err);
      process.exit(1);
    });
}
