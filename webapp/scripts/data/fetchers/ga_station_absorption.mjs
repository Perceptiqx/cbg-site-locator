// Dataset 3: Derived GA station absorption per GOBARdhan Handbook cl. 5.2.2.
import path from 'node:path';
import { deriveGaStationAbsorption } from '../../../shared/ga-absorption.js';
import { SNAPSHOTS_DIR } from '../lib/config.mjs';
import { readJsonIfExists } from '../lib/io.mjs';

export { deriveGaStationAbsorption };

export async function fetchGaStationAbsorption({ gobardhanSnapshot = null, cgdSnapshot = null, snapshotsDir = SNAPSHOTS_DIR } = {}) {
  const gb = gobardhanSnapshot || readJsonIfExists(path.join(snapshotsDir, 'gobardhan.json'));
  const cgd = cgdSnapshot || readJsonIfExists(path.join(snapshotsDir, 'cgd_stations.json'));
  const fetchedAt = new Date().toISOString();

  if (!gb || !Object.keys(gb.ga || {}).length) {
    const existing = readJsonIfExists(path.join(snapshotsDir, 'ga_station_absorption.json'));
    if (existing) {
      return {
        snapshot: existing,
        records: Object.keys(existing.byGa || {}).length,
        status: 'stale',
        notes: 'gobardhan snapshot unavailable; retained prior ga_station_absorption',
        sourceUrl: 'https://gobardhan.gov.in/api/v1/public/locator',
        fetchedAt: existing.derivedAt || fetchedAt,
        retainExisting: true,
      };
    }
    return {
      snapshot: { derivedAt: fetchedAt, clause: 'H5/5.2.2', summary: { totalGAs: 0, gasWithOperationalStations: 0 }, byGa: {} },
      records: 0,
      status: 'stale',
      notes: 'Requires gobardhan snapshot first',
      sourceUrl: 'https://gobardhan.gov.in/api/v1/public/locator',
      fetchedAt,
    };
  }

  const derived = deriveGaStationAbsorption(gb, cgd || { stations: [] });
  const hasStations = (cgd?.stations?.length || 0) > 0;
  return {
    snapshot: derived,
    records: Object.keys(derived.byGa).length,
    status: hasStations ? 'ok' : 'partial',
    notes: hasStations ? '' : 'CGD stations missing; station absorption defaulted to library value',
    sourceUrl: 'https://gobardhan.gov.in/api/v1/public/locator',
    fetchedAt: derived.derivedAt,
  };
}
