// Dataset registry and spatial configuration for scripts/data/.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LIBRARY from '../../../public/data/feedstock_library.json' with { type: 'json' };
import { APTG_BBOX, TILE_DEG, GRID_CELL_M, tileId, tileBounds, tilesInBbox, inBbox, gridShapeForTile, cellCoord } from '../../../shared/grid-tile.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const WEBAPP_ROOT = path.resolve(here, '..', '..', '..');
export const REPO_ROOT = path.resolve(WEBAPP_ROOT, '..');
export const PUBLIC_DATA_DIR = path.resolve(process.env.DATA_OUT_DIR || path.join(WEBAPP_ROOT, 'public', 'data'));
export const SNAPSHOTS_DIR = path.join(PUBLIC_DATA_DIR, 'snapshots');
export const GRIDS_DIR = path.join(PUBLIC_DATA_DIR, 'grids');
export const MANIFEST_PATH = path.join(PUBLIC_DATA_DIR, 'manifest.json');

export const LIB_GLOBALS = LIBRARY.globals;
export const STALE_DAYS = LIB_GLOBALS.snapshot_stale_days.value;
export const MAX_UPSTREAM_CONCURRENCY = 2;

export { APTG_BBOX, TILE_DEG, GRID_CELL_M, tileId, tileBounds, tilesInBbox, inBbox, gridShapeForTile, cellCoord };

export const DATASETS = {
  gobardhan: {
    dataset: 'gobardhan',
    cadence: 'weekly',
    storage: 'snapshot',
    path: 'snapshots/gobardhan.json',
    sourceUrl: 'https://gobardhan.gov.in/api/v1/public/locator',
    licence: 'Public Government of India portal (DDWS / GOBARdhan)',
    description: 'GOBARdhan registered plants, GAIL IP/SV injection points and all-India GA residual capacities',
  },
  cgd_stations: {
    dataset: 'cgd_stations',
    cadence: 'weekly',
    storage: 'snapshot',
    path: 'snapshots/cgd_stations.json',
    sourceUrl: 'https://mcgdplgis.com/server/rest/services/MeghaGas_Stations_for_Public_View/MapServer',
    licence: 'Public CGD operator GIS & station directories (Megha, BGL, Torrent, MNGL, AGP)',
    description: 'CNG, mother, DBS and CGS stations across AP+TG with operator and GA tagging',
  },
  ga_station_absorption: {
    dataset: 'ga_station_absorption',
    cadence: 'monthly',
    storage: 'snapshot',
    path: 'snapshots/ga_station_absorption.json',
    sourceUrl: 'https://gobardhan.gov.in/api/v1/public/locator',
    licence: 'Derived from GOBARdhan GA intake + CGD station counts (H5/5.2.2)',
    description: 'Per-GA consumption estimate, operational stations, and clamped station absorption/residual',
  },
  settlements: {
    dataset: 'settlements',
    cadence: 'monthly',
    storage: 'grid',
    path: 'grids/settlements',
    sourceUrl: 'https://www.openstreetmap.org/copyright',
    licence: 'ODbL 1.0 (OpenStreetMap contributors via Overpass)',
    description: 'OSM cities, towns, villages, hamlets and residential/industrial landuse polygons (0.25 deg tiles)',
  },
  buildings: {
    dataset: 'buildings',
    cadence: 'quarterly',
    storage: 'grid',
    path: 'grids/buildings',
    sourceUrl: 'https://sites.research.google/open-buildings/',
    licence: 'CC BY-4.0 (Google Open Buildings v3; GHSL fallback CC BY-4.0)',
    description: '250 m building count & footprint-share grid filtered to confidence >= 0.7 (GHSL fallback)',
  },
  cropland_irrigation: {
    dataset: 'cropland_irrigation',
    cadence: 'quarterly',
    storage: 'grid',
    path: 'grids/cropland_irrigation',
    sourceUrl: 'https://planetarycomputer.microsoft.com/dataset/modis-13Q1-061',
    licence: 'CC BY-4.0 (ESA WorldCover 2021) + Public Domain / LP DAAC (MODIS MOD13Q1)',
    description: '250 m WorldCover cropland + MODIS MOD13Q1 kharif/rabi double-cropped 1 km irrigated proxy',
  },
  waterways: {
    dataset: 'waterways',
    cadence: 'monthly',
    storage: 'grid',
    path: 'grids/waterways',
    sourceUrl: 'https://indiawris.gov.in/',
    licence: 'ODbL 1.0 (OSM) + Public India-WRIS canal layers',
    description: 'OSM canals, rivers, drains and India-WRIS public canals (0.25 deg tiles)',
  },
  power_assets: {
    dataset: 'power_assets',
    cadence: 'monthly',
    storage: 'grid',
    path: 'grids/power_assets',
    sourceUrl: 'https://gisviewer.apiic.in/',
    licence: 'ODbL 1.0 (OSM) + Public AP/TG utility GIS (APIIC/TGRAC)',
    description: 'Substations and transmission/distribution lines with explicit voltage_kv and source dates (0.25 deg tiles)',
  },
  livestock: {
    dataset: 'livestock',
    cadence: 'yearly',
    storage: 'snapshot',
    path: 'snapshots/livestock.json',
    sourceUrl: 'https://data.gov.in/',
    licence: 'GODL-India (DAHD Livestock Census 2019)',
    description: 'District cattle & buffalo totals and dairy bovine density per km2',
  },
  policy: {
    dataset: 'policy',
    cadence: 'static',
    storage: 'snapshot',
    path: 'snapshots/policy.json',
    sourceUrl: 'https://gobardhan.gov.in/',
    licence: 'Government of India (GOBARdhan Handbook 2026)',
    description: 'Clause-referenced GOBARdhan Handbook 2026 verified policy constants',
  },
};

export const CADENCE_DATASETS = {
  live: ['gobardhan', 'cgd_stations', 'ga_station_absorption', 'policy'],
  monthly: ['ga_station_absorption', 'settlements', 'waterways', 'power_assets'],
  heavy: ['buildings', 'cropland_irrigation'],
  yearly: ['livestock', 'policy'],
  all: ['gobardhan', 'cgd_stations', 'ga_station_absorption', 'settlements', 'buildings', 'cropland_irrigation', 'waterways', 'power_assets', 'livestock', 'policy'],
};
