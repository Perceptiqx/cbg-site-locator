// Dataset 2: CGD stations across Megha GIS, BGL, Torrent, MNGL, AGP with bundled fallback.
import path from 'node:path';
import { MEGHA_URL } from '../../../shared/refresh-data.js';
import {
  CGD_OPERATOR_SOURCES, parseMeghaStations, parseBglHtml, parseTorrentHtml,
  parseMnglHtml, parseAgpData, stationsFromGeoJson, mergeCgdStations,
} from '../../../shared/cgd-adapters.js';
import { PUBLIC_DATA_DIR, SNAPSHOTS_DIR } from '../lib/config.mjs';
import { fetchWithRetry, readJsonIfExists, withConcurrency } from '../lib/io.mjs';

export { parseMeghaStations, parseBglHtml, parseTorrentHtml, parseMnglHtml, parseAgpData, stationsFromGeoJson, mergeCgdStations };

export function parseCgdBundle({ meghaByLayer = {}, bglHtmlByPid = {}, torrentHtml = '', mnglHtml = '', agpRaw = null, fallbackGeoJsons = [], sourceDate = new Date().toISOString() }) {
  const liveByOperator = {};
  const meghaRecords = [];
  for (const [layerKey, rows] of Object.entries(meghaByLayer)) {
    const layer = Number(layerKey);
    if (Array.isArray(rows) && rows.length) meghaRecords.push(...parseMeghaStations(rows, layer, sourceDate));
  }
  liveByOperator['Megha City Gas'] = { ok: meghaRecords.length > 0, records: meghaRecords, url: MEGHA_URL };

  const bglRecords = Object.entries(bglHtmlByPid).flatMap(([pid, html]) => parseBglHtml(html, { pid: Number(pid), sourceDate }));
  liveByOperator['Bhagyanagar Gas'] = { ok: bglRecords.length > 0, records: bglRecords, url: CGD_OPERATOR_SOURCES.bgl.url };

  const torrentRecords = torrentHtml ? parseTorrentHtml(torrentHtml, { sourceDate }) : [];
  liveByOperator['Torrent Gas'] = { ok: torrentRecords.length > 0, records: torrentRecords, url: CGD_OPERATOR_SOURCES.torrent.url };

  const mnglRecords = mnglHtml ? parseMnglHtml(mnglHtml, { sourceDate }) : [];
  liveByOperator['MNGL'] = { ok: mnglRecords.length > 0, records: mnglRecords, url: CGD_OPERATOR_SOURCES.mngl.url };

  const agpRecords = agpRaw ? parseAgpData(agpRaw, { sourceDate }) : [];
  liveByOperator['AGP City Gas'] = { ok: agpRecords.length > 0, records: agpRecords, url: CGD_OPERATOR_SOURCES.agp.url };

  const fallbackRecords = fallbackGeoJsons.flatMap(({ fc, type }) => stationsFromGeoJson(fc, type, sourceDate));
  const merged = mergeCgdStations(liveByOperator, fallbackRecords);

  const byOperator = {};
  const byType = {};
  for (const s of merged.records) {
    byOperator[s.operator] = (byOperator[s.operator] || 0) + 1;
    byType[s.type] = (byType[s.type] || 0) + 1;
  }

  return {
    fetchedAt: sourceDate,
    status: merged.status,
    counts: { total: merged.records.length, byOperator, byType },
    operatorStatus: merged.operatorStatus,
    stations: merged.records,
  };
}

function loadBundledFallbackGeoJsons() {
  return [
    { type: 'CNG', fc: readJsonIfExists(path.join(PUBLIC_DATA_DIR, 'cng.geojson')) },
    { type: 'mother', fc: readJsonIfExists(path.join(PUBLIC_DATA_DIR, 'mother.geojson')) },
    { type: 'CGS', fc: readJsonIfExists(path.join(PUBLIC_DATA_DIR, 'cgs.geojson')) },
  ].filter(x => x.fc);
}

async function queryMeghaLayer(layer, fetchImpl) {
  const all = [];
  for (let offset = 0; offset < 12000; offset += 1000) {
    const q = new URLSearchParams({ where: '1=1', outFields: '*', returnGeometry: 'true', outSR: '4326', f: 'json', resultOffset: String(offset), resultRecordCount: '1000' });
    const r = await fetchWithRetry(`${MEGHA_URL}/${layer}/query?${q}`, {}, { timeoutMs: 18000, retries: 1, fetchImpl });
    const j = await r.json();
    if (j.error || !Array.isArray(j.features)) throw new Error(j.error?.message || `Megha layer ${layer} schema error`);
    all.push(...j.features);
    if (!j.exceededTransferLimit) return all;
  }
  throw new Error(`Megha layer ${layer} pagination limit exceeded`);
}

export async function fetchCgdStations({ seedLocal = false, fetchImpl = fetch, snapshotsDir = SNAPSHOTS_DIR } = {}) {
  const existing = readJsonIfExists(path.join(snapshotsDir, 'cgd_stations.json'));
  const fetchedAt = new Date().toISOString();
  const fallbackGeoJsons = loadBundledFallbackGeoJsons();
  const fallbackRecords = fallbackGeoJsons.flatMap(({ fc, type }) => stationsFromGeoJson(fc, type, fetchedAt));

  if (seedLocal) {
    const merged = mergeCgdStations({}, fallbackRecords);
    const byOperator = {};
    const byType = {};
    for (const s of merged.records) {
      byOperator[s.operator] = (byOperator[s.operator] || 0) + 1;
      byType[s.type] = (byType[s.type] || 0) + 1;
    }
    const snapshot = {
      fetchedAt,
      status: merged.records.length ? 'partial' : 'stale',
      counts: { total: merged.records.length, byOperator, byType },
      operatorStatus: merged.operatorStatus,
      stations: merged.records,
    };
    return {
      snapshot,
      records: merged.records.length,
      status: snapshot.status,
      notes: 'Seeded from bundled public/data/{cng,mother,cgs}.geojson',
      sourceUrl: MEGHA_URL,
      fetchedAt,
    };
  }

  const liveByOperator = {};
  const tasks = [
    async () => {
      const meghaResults = await withConcurrency([0, 1, 2, 3, 4].map(layer => async () => ({ layer, rows: await queryMeghaLayer(layer, fetchImpl) })), 2);
      const records = [];
      const errors = [];
      for (const r of meghaResults) {
        if (r.status === 'fulfilled') records.push(...parseMeghaStations(r.value.rows, r.value.layer, fetchedAt));
        else errors.push(r.reason.message);
      }
      liveByOperator['Megha City Gas'] = { ok: records.length > 0, records, url: MEGHA_URL, error: errors[0] || null };
    },
    async () => {
      const bglResults = await withConcurrency([2, 3, 4].map(pid => async () => {
        const url = `https://engage.bglgas.com/FrontPage.aspx?pid=${pid}`;
        const html = await (await fetchWithRetry(url, {}, { timeoutMs: 12000, retries: 0, fetchImpl })).text();
        return parseBglHtml(html, { pid, sourceUrl: url, sourceDate: fetchedAt });
      }), 2);
      const records = bglResults.flatMap(r => r.status === 'fulfilled' ? r.value : []);
      liveByOperator['Bhagyanagar Gas'] = { ok: records.length > 0, records, url: CGD_OPERATOR_SOURCES.bgl.url, error: records.length ? null : 'No parseable coordinates returned; fallback retained' };
    },
    async () => {
      try {
        const html = await (await fetchWithRetry(CGD_OPERATOR_SOURCES.torrent.url, {}, { timeoutMs: 12000, retries: 0, fetchImpl })).text();
        const records = parseTorrentHtml(html, { sourceDate: fetchedAt });
        liveByOperator['Torrent Gas'] = { ok: records.length > 0, records, url: CGD_OPERATOR_SOURCES.torrent.url, error: records.length ? null : 'Address-only select returned; fallback retained' };
      } catch (e) {
        liveByOperator['Torrent Gas'] = { ok: false, records: [], url: CGD_OPERATOR_SOURCES.torrent.url, error: e.message };
      }
    },
    async () => {
      try {
        const html = await (await fetchWithRetry(CGD_OPERATOR_SOURCES.mngl.url, {}, { timeoutMs: 12000, retries: 0, fetchImpl })).text();
        const records = parseMnglHtml(html, { sourceDate: fetchedAt });
        liveByOperator['MNGL'] = { ok: records.length > 0, records, url: CGD_OPERATOR_SOURCES.mngl.url, error: records.length ? null : 'No AP/TG coordinates extracted; fallback retained' };
      } catch (e) {
        liveByOperator['MNGL'] = { ok: false, records: [], url: CGD_OPERATOR_SOURCES.mngl.url, error: e.message };
      }
    },
    async () => {
      try {
        const html = await (await fetchWithRetry(CGD_OPERATOR_SOURCES.agp.url, {}, { timeoutMs: 12000, retries: 0, fetchImpl })).text();
        const records = parseAgpData(html, { sourceDate: fetchedAt });
        liveByOperator['AGP City Gas'] = { ok: records.length > 0, records, url: CGD_OPERATOR_SOURCES.agp.url, error: records.length ? null : 'JS widget without public coordinates; fallback retained' };
      } catch (e) {
        liveByOperator['AGP City Gas'] = { ok: false, records: [], url: CGD_OPERATOR_SOURCES.agp.url, error: e.message };
      }
    },
  ];

  await withConcurrency(tasks, 2);
  const merged = mergeCgdStations(liveByOperator, fallbackRecords);
  if (!merged.records.length && existing) {
    return { snapshot: existing, records: existing.stations?.length || 0, status: 'stale', notes: 'All CGD sources failed; retained prior snapshot', sourceUrl: MEGHA_URL, fetchedAt: existing.fetchedAt || fetchedAt, retainExisting: true };
  }
  const byOperator = {};
  const byType = {};
  for (const s of merged.records) {
    byOperator[s.operator] = (byOperator[s.operator] || 0) + 1;
    byType[s.type] = (byType[s.type] || 0) + 1;
  }
  const snapshot = {
    fetchedAt,
    status: merged.status,
    counts: { total: merged.records.length, byOperator, byType },
    operatorStatus: merged.operatorStatus,
    stations: merged.records,
  };
  return {
    snapshot,
    records: merged.records.length,
    status: merged.status,
    notes: merged.status === 'partial' ? 'Megha live + curated fallback where operator locator lacks coordinates' : '',
    sourceUrl: MEGHA_URL,
    fetchedAt,
  };
}
