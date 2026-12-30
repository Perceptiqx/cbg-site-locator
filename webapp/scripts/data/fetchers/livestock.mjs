// Dataset 9 (yearly): Livestock Census 2019 district totals -> dairy bovine density per km2.
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, SNAPSHOTS_DIR } from '../lib/config.mjs';
import { fetchWithRetry, readJsonIfExists } from '../lib/io.mjs';

export const BUNDLED_LIVESTOCK_CSV = path.join(REPO_ROOT, 'data', 'feasibility', 'livestock_census_2019_aptg.csv');
export const LIVESTOCK_SOURCE_URL = 'https://data.gov.in/';

const num = v => (v == null || String(v).trim() === '' || !Number.isFinite(+v) ? null : +v);

function parseCsvRows(csvText) {
  const lines = String(csvText || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const parseLine = line => {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out.map(s => s.trim());
  };
  const head = parseLine(lines[0]);
  return lines.slice(1).map(l => {
    const cols = parseLine(l);
    return Object.fromEntries(head.map((h, i) => [h, cols[i] ?? '']));
  });
}

export function parseLivestockCsv(csvText, defaultSource = BUNDLED_LIVESTOCK_CSV) {
  const rows = parseCsvRows(csvText);
  const byDistrict = {};
  let verifiedCount = 0;
  for (const r of rows) {
    const state = (r.state || r.State || '').trim();
    const district = (r.district || r.District || '').trim();
    if (!district) continue;
    const cattle = num(r.cattle ?? r.Cattle);
    const buffalo = num(r.buffalo ?? r.buffaloes ?? r.Buffalo);
    const totalBovines = (cattle != null || buffalo != null) ? (cattle || 0) + (buffalo || 0) : null;
    const areaKm2 = num(r.area_km2 ?? r.areaKm2);
    const dairyDensityPerKm2 = totalBovines != null && areaKm2 > 0 ? +(totalBovines / areaKm2).toFixed(2) : null;
    if (totalBovines != null) verifiedCount++;
    byDistrict[`${state.toLowerCase()}|${district.toLowerCase()}`] = {
      state,
      district,
      cattle,
      buffalo,
      totalBovines,
      areaKm2,
      dairyDensityPerKm2,
      censusYear: r.census_year || '2019',
      source: r.source || defaultSource,
      sourceDate: r.source_date || null,
      notes: r.notes || '',
    };
  }
  return { byDistrict, totalDistricts: Object.keys(byDistrict).length, verifiedDistricts: verifiedCount };
}

export function parseDataGovLivestock(records = [], areaLookup = {}) {
  const byDistrict = {};
  for (const r of records) {
    const state = String(r.state_name || r.State || r.state || '').trim();
    const district = String(r.district_name || r.District || r.district || '').trim();
    if (!district || !/andhra pradesh|telangana/i.test(state)) continue;
    const cattle = num(r.cattle_total ?? r.cattle ?? r.Cattle);
    const buffalo = num(r.buffalo_total ?? r.buffalo ?? r.Buffalo);
    if (cattle == null && buffalo == null) continue;
    const totalBovines = (cattle || 0) + (buffalo || 0);
    const areaKm2 = num(r.area_km2 ?? areaLookup[`${state.toLowerCase()}|${district.toLowerCase()}`]);
    const dairyDensityPerKm2 = areaKm2 > 0 ? +(totalBovines / areaKm2).toFixed(2) : null;
    byDistrict[`${state.toLowerCase()}|${district.toLowerCase()}`] = {
      state, district, cattle, buffalo, totalBovines, areaKm2, dairyDensityPerKm2,
      censusYear: '2019', source: 'https://data.gov.in/', sourceDate: r.updated_date || null, notes: '',
    };
  }
  return { byDistrict, totalDistricts: Object.keys(byDistrict).length, verifiedDistricts: Object.keys(byDistrict).length };
}

export async function fetchLivestock({ seedLocal = false, fetchImpl = fetch, snapshotsDir = SNAPSHOTS_DIR, resourceId = process.env.DATA_GOV_LIVESTOCK_RESOURCE || '', apiKey = process.env.DATA_GOV_API_KEY || '' } = {}) {
  const fetchedAt = new Date().toISOString();
  const existing = readJsonIfExists(path.join(snapshotsDir, 'livestock.json'));
  const csvText = fs.existsSync(BUNDLED_LIVESTOCK_CSV) ? fs.readFileSync(BUNDLED_LIVESTOCK_CSV, 'utf8') : '';
  const bundled = csvText ? parseLivestockCsv(csvText, 'Bundled DAHD / district profile CSV') : { byDistrict: {}, totalDistricts: 0, verifiedDistricts: 0 };

  if (!seedLocal && apiKey && /^[0-9a-f-]{36}$/i.test(resourceId)) {
    try {
      const q = new URLSearchParams({ 'api-key': apiKey, format: 'json', limit: '1000' });
      const url = `https://api.data.gov.in/resource/${resourceId}?${q}`;
      const r = await fetchWithRetry(url, { headers: { accept: 'application/json' } }, { timeoutMs: 15000, retries: 1, fetchImpl });
      const body = await r.json();
      const areaLookup = Object.fromEntries(Object.entries(bundled.byDistrict).map(([k, v]) => [k, v.areaKm2]));
      const parsed = parseDataGovLivestock(body?.records || [], areaLookup);
      if (parsed.verifiedDistricts > 0) {
        const merged = { ...bundled.byDistrict, ...parsed.byDistrict };
        const verifiedCount = Object.values(merged).filter(d => d.totalBovines != null).length;
        return {
          snapshot: { fetchedAt, censusYear: '2019', source: 'data.gov.in + bundled CSV', counts: { totalDistricts: Object.keys(merged).length, verifiedDistricts: verifiedCount }, byDistrict: merged },
          records: verifiedCount,
          status: verifiedCount >= Object.keys(merged).length ? 'ok' : 'partial',
          notes: 'Populated via data.gov.in Livestock Census resource',
          sourceUrl: `https://data.gov.in/resource/${resourceId}`,
          fetchedAt,
        };
      }
    } catch { /* fall through cleanly to bundled CSV */ }
  }

  if (bundled.totalDistricts > 0) {
    return {
      snapshot: {
        fetchedAt,
        censusYear: '2019',
        source: 'Bundled district CSV fallback (data.gov.in key/resource not supplied)',
        counts: { totalDistricts: bundled.totalDistricts, verifiedDistricts: bundled.verifiedDistricts },
        byDistrict: bundled.byDistrict,
      },
      records: bundled.verifiedDistricts,
      status: 'partial',
      notes: 'Bundled CSV fallback: verified Khammam counts populated; remaining AP/TG districts awaiting DATA_GOV_LIVESTOCK_RESOURCE',
      sourceUrl: LIVESTOCK_SOURCE_URL,
      fetchedAt,
    };
  }

  if (existing) {
    return { snapshot: existing, records: existing.counts?.verifiedDistricts || 0, status: 'stale', notes: 'Retained prior snapshot', sourceUrl: LIVESTOCK_SOURCE_URL, fetchedAt: existing.fetchedAt || fetchedAt, retainExisting: true };
  }
  return { snapshot: { fetchedAt, censusYear: '2019', counts: { totalDistricts: 0, verifiedDistricts: 0 }, byDistrict: {} }, records: 0, status: 'stale', notes: 'No livestock data available', sourceUrl: LIVESTOCK_SOURCE_URL, fetchedAt };
}
