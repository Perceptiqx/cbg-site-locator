import { json, fail, fetchJSON } from './_lib/util.js';
import { upstream } from './_lib/upstream.js';
import { LOCATOR_URL, MEGHA_URL, KVKS_URL, locatorLayers, meghaLayer, kvkLayers } from '../shared/refresh-data.js';
import {
  CGD_OPERATOR_SOURCES, parseMeghaStations, parseBglHtml, parseTorrentHtml,
  parseMnglHtml, parseAgpData, mergeCgdStations,
} from '../shared/cgd-adapters.js';
import { deriveGaStationAbsorption } from '../shared/ga-absorption.js';

let cached = null, inflight = null;
const TTL = 60000;

async function megha(layer) {
  const all = [], signal = AbortSignal.timeout(42000);
  for (let offset = 0; offset < 12000; offset += 1000) {
    const q = new URLSearchParams({ where: '1=1', outFields: '*', returnGeometry: 'true', outSR: '4326', f: 'json', resultOffset: String(offset), resultRecordCount: '1000' });
    const j = await upstream(s => fetchJSON(`${MEGHA_URL}/${layer}/query?${q}`, { signal: s || signal }, 18000), signal);
    if (j.error || !Array.isArray(j.features)) throw new Error(j.error?.message || 'GIS schema changed');
    all.push(...j.features);
    if (!j.exceededTransferLimit) return { adapted: meghaLayer(all, layer), rawRows: all, layer };
  }
  throw new Error('GIS pagination limit exceeded; layer retained');
}

async function probeOtherOperators(started) {
  const probe = async (url, parser) => {
    try {
      const res = await upstream(s => fetch(url, { signal: s ? AbortSignal.any([s, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000) }));
      if (!res?.ok) return [];
      const text = await res.text();
      return parser(text);
    } catch { return []; }
  };
  const bgl = (await Promise.all([2, 3, 4].map(pid => probe(`https://engage.bglgas.com/FrontPage.aspx?pid=${pid}`, h => parseBglHtml(h, { pid, sourceDate: started }))))).flat();
  const torrent = await probe(CGD_OPERATOR_SOURCES.torrent.url, h => parseTorrentHtml(h, { sourceDate: started }));
  const mngl = await probe(CGD_OPERATOR_SOURCES.mngl.url, h => parseMnglHtml(h, { sourceDate: started }));
  const agp = await probe(CGD_OPERATOR_SOURCES.agp.url, h => parseAgpData(h, { sourceDate: started }));
  return {
    'Bhagyanagar Gas': { ok: bgl.length > 0, records: bgl, url: CGD_OPERATOR_SOURCES.bgl.url },
    'Torrent Gas': { ok: torrent.length > 0, records: torrent, url: CGD_OPERATOR_SOURCES.torrent.url },
    'MNGL': { ok: mngl.length > 0, records: mngl, url: CGD_OPERATOR_SOURCES.mngl.url },
    'AGP City Gas': { ok: agp.length > 0, records: agp, url: CGD_OPERATOR_SOURCES.agp.url },
  };
}

export async function refreshSources({ probeOperators = false } = {}) {
  const started = new Date().toISOString();
  const jobs = [
    ['gobardhan', () => upstream(() => fetchJSON(LOCATOR_URL, {}, 22000)).then(raw => ({ raw, layers: locatorLayers(raw) }))],
    ['gobardhan-kvks', () => upstream(() => fetchJSON(KVKS_URL, {}, 22000)).then(raw => ({ raw, layers: kvkLayers(raw) }))],
    ...[0, 1, 2, 3, 4].map(n => [`megha-${n}`, () => megha(n)]),
  ];

  // Bounded 2-worker queue per instance (Rule 6)
  const settled = new Array(jobs.length);
  let cursor = 0;
  await Promise.all([0, 1].map(async () => {
    while (cursor < jobs.length) {
      const i = cursor++;
      try { settled[i] = { status: 'fulfilled', value: await jobs[i][1]() }; }
      catch (reason) { settled[i] = { status: 'rejected', reason }; }
    }
  }));

  const sources = [], layers = {}, operatorUpdates = [], meghaStations = [];
  let portal = null, rawPortal = null;
  settled.forEach((r, i) => {
    const id = jobs[i][0];
    if (r.status === 'fulfilled') {
      if (id === 'gobardhan') {
        rawPortal = r.value.raw;
        portal = r.value.layers;
        Object.assign(layers, { plants: portal.plants, ipsv: portal.ipsv });
      } else if (id === 'gobardhan-kvks') {
        Object.assign(layers, { kvks: r.value.layers.kvks });
      } else {
        operatorUpdates.push(r.value.adapted);
        meghaStations.push(...parseMeghaStations(r.value.rawRows, r.value.layer, started));
      }
      const url = id === 'gobardhan' ? LOCATOR_URL : id === 'gobardhan-kvks' ? KVKS_URL : MEGHA_URL;
      const records = id === 'gobardhan' ? portal.plants.features.length
        : id === 'gobardhan-kvks' ? r.value.layers.records
        : r.value.adapted.features.length;
      sources.push({
        id, status: 'updated', checked_at: started,
        source_date: id === 'gobardhan' ? portal.generatedAt : id === 'gobardhan-kvks' ? r.value.layers.generatedAt : started,
        url, records,
      });
    } else {
      const url = id === 'gobardhan' ? LOCATOR_URL : id === 'gobardhan-kvks' ? KVKS_URL : MEGHA_URL;
      sources.push({ id, status: 'failed', checked_at: started, error: r.reason.message, url });
    }
  });

  const extraOps = probeOperators ? await probeOtherOperators(started) : {};
  for (const [id, url, opName] of [
    ['BGL', 'https://engage.bglgas.com/FrontPage.aspx?pid=2', 'Bhagyanagar Gas'],
    ['Torrent', 'https://torrentgas.com/User/Info/BusinessAreas', 'Torrent Gas'],
    ['MNGL', 'https://mngl.in/cng/cylinders-filling-stations', 'MNGL'],
    ['IndianOil / Godavari / AGP', 'https://pngrb.gov.in/', 'AGP City Gas'],
  ]) {
    const hit = extraOps[opName];
    if (hit?.ok && hit.records.length) {
      sources.push({ id, status: 'updated', checked_at: started, source_date: started, url, records: hit.records.length });
    } else {
      sources.push({ id, status: 'manual-review', url, error: 'No validated structured adapter. Existing snapshot retained; import verified coordinates to update.' });
    }
  }

  // Normalized live snapshots + manifest updates for Model 8.1 Data & sources UI.
  const snapshots = {};
  const manifestUpdates = [];

  if (portal) {
    const plantList = portal.plants.features.map(f => ({
      id: f.properties.id, code: f.properties.code, name: f.properties.name,
      state: f.properties.state, district: f.properties.district, status: f.properties.status,
      tpd: f.properties.tpd, feedText: f.properties.feedstock, gaCode: f.properties.ga_code,
      gaName: f.properties.ga, nearestTapoffCode: f.properties.nearest_tapoff_code,
      nearestTapoffKm: f.properties.nearest_tapoff_km, coords: f.geometry.coordinates,
    }));
    const ipList = portal.ipsv.features.map(f => ({
      id: f.properties.id, code: f.properties.code, name: f.properties.name,
      state: f.properties.state, district: f.properties.district, published: true,
      tapoff: f.properties.tapoff, status: f.properties.status, network: f.properties.network,
      pipeline: f.properties.pipeline, operator: f.properties.operator, coords: f.geometry.coordinates,
    }));
    const gaMap = Object.fromEntries(Object.entries(portal.ga).map(([k, g]) => [k, { ...g, intakeTpd: g.intake_tpd, committedTpd: g.committed_tpd, residualTpd: g.residual_tpd }]));
    snapshots.gobardhan = {
      fetchedAt: started,
      generatedAt: portal.generatedAt || rawPortal?.generatedAt || started,
      counts: { plants: plantList.length, injectionPoints: ipList.length, ga: Object.keys(gaMap).length, kvks: layers.kvks?.features?.length || 0 },
      plants: plantList,
      injectionPoints: ipList,
      ga: gaMap,
    };
    manifestUpdates.push({
      dataset: 'gobardhan', sourceUrl: LOCATOR_URL,
      licence: 'Public Government of India portal (DDWS / GOBARdhan)',
      fetchedAt: started, records: plantList.length + ipList.length + Object.keys(gaMap).length,
      status: 'ok', cadence: 'weekly', storage: 'snapshot', path: 'snapshots/gobardhan.json',
    });
  }

  if (layers.kvks?.features?.length) {
    snapshots.gobardhan_kvks = {
      fetchedAt: started,
      counts: { kvks: layers.kvks.features.length },
      kvks: layers.kvks.features.map(f => ({
        id: f.properties.id, name: f.properties.name, state: f.properties.state, district: f.properties.district,
        mappedPlants: f.properties.mapped_plants, coords: f.geometry.coordinates,
      })),
    };
    manifestUpdates.push({
      dataset: 'gobardhan_kvks', sourceUrl: KVKS_URL,
      licence: 'Public Government of India portal (DDWS / GOBARdhan KVK map)',
      fetchedAt: started, records: layers.kvks.features.length,
      status: 'ok', cadence: 'weekly', storage: 'snapshot', path: 'snapshots/gobardhan_kvks.json',
    });
  }

  if (meghaStations.length || Object.values(extraOps).some(x => x.ok)) {
    const mergedCgd = mergeCgdStations({ 'Megha City Gas': { ok: meghaStations.length > 0, records: meghaStations, url: MEGHA_URL }, ...extraOps }, []);
    snapshots.cgd_stations = {
      fetchedAt: started,
      status: mergedCgd.status,
      counts: { total: mergedCgd.records.length },
      operatorStatus: mergedCgd.operatorStatus,
      stations: mergedCgd.records,
    };
    manifestUpdates.push({
      dataset: 'cgd_stations', sourceUrl: MEGHA_URL,
      licence: 'Public CGD operator GIS & station directories',
      fetchedAt: started, records: mergedCgd.records.length,
      status: mergedCgd.status === 'stale' ? 'partial' : mergedCgd.status, cadence: 'weekly', storage: 'snapshot', path: 'snapshots/cgd_stations.json',
    });
  }

  if (snapshots.gobardhan) {
    const absorption = deriveGaStationAbsorption(snapshots.gobardhan, snapshots.cgd_stations || { stations: [] });
    snapshots.ga_station_absorption = absorption;
    manifestUpdates.push({
      dataset: 'ga_station_absorption', sourceUrl: LOCATOR_URL,
      licence: 'Derived from GOBARdhan GA intake + CGD station counts (H5/5.2.2)',
      fetchedAt: started, records: Object.keys(absorption.byGa).length,
      status: snapshots.cgd_stations ? 'ok' : 'partial', cadence: 'monthly', storage: 'snapshot', path: 'snapshots/ga_station_absorption.json',
    });
  }

  return {
    refreshed_at: started,
    layers,
    operatorUpdates,
    ga: portal?.ga,
    links: portal?.links,
    generatedAt: portal?.generatedAt,
    sources,
    snapshots,
    manifestUpdates,
  };
}

const SHARED_TTL = 6 * 3600;

/**
 * GET ?snapshot=1 — the start-up refresh. The answer is the same for every visitor, so the CDN
 * holds it for six hours instead of each new browser re-running the harvest. Nothing is cached
 * unless at least one source really updated; a run with failures is held for ten minutes only.
 */
async function sharedSnapshot() {
  try {
    const value = await runRefresh();
    const updated = value.sources.some(x => x.status === 'updated');
    const failed = value.sources.some(x => x.status === 'failed');
    return json(value, updated ? { cache: failed ? 600 : SHARED_TTL, swr: failed ? 0 : 86400 } : {});
  } catch (e) {
    return fail(`Refresh failed: ${e.message}. Existing data retained.`, 502);
  }
}

function runRefresh(options) {
  if (!inflight) {
    inflight = refreshSources(options)
      .then(v => { if (v.sources.some(x => x.status === 'updated')) cached = { t: Date.now(), v }; return v; })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

export async function GET(request) {
  if (request && new URL(request.url).searchParams.get('snapshot') === '1') return sharedSnapshot();
  return json({
    sources: ['GOBARdhan public locator', 'GOBARdhan public KVKs', 'Megha public GIS (five layers)', 'Derived GA station absorption'],
    snapshotDatasets: ['gobardhan', 'gobardhan_kvks', 'cgd_stations', 'ga_station_absorption'],
    fallback: 'Last successful browser snapshot, then bundled data',
    privateEndpoints: false,
  });
}

export async function POST(request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return fail('Same-origin refresh required', 403);
  if (cached && Date.now() - cached.t < TTL) return json({ ...cached.v, reused: true });
  try {
    let probeOperators = true;
    try {
      const body = await request.clone().json().catch(() => ({}));
      if (body && body.probeOperators === false) probeOperators = false;
    } catch { /* default true */ }
    return json(await runRefresh({ probeOperators }));
  } catch (e) {
    return fail(`Refresh failed: ${e.message}. Existing data retained.`, 502);
  }
}
