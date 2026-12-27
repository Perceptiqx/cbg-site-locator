/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
/**
 * UI 9.2 — crop mix within 10 / 25 km rings.
 * Allocates mandal season×crop acres by WorldCover cropland share of each mandal inside the ring.
 * JSON lives at public/data/crop_mix_ap_tg.json (fetched in browser; injected in Node tests).
 */
import { km } from './lib/geo.js';
import { districtKeyFromPlace, resolveCropMixDistrict } from './lib/crop-mix-district.js';

const fin = Number.isFinite;
const num = (v, d = 0) => (fin(+v) ? +v : d);

let MIX = {
  version: 'crop-mix-pending',
  sources: [],
  method: 'Crop mix JSON not loaded yet',
  contractTargetAcres: 1298,
  backupSharePct: 20,
  cropInputs: {},
  rows: [],
};
let _rowsByMandal = null;
let _loadPromise = null;

function dataUrl(path) {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  return `${base.replace(/\/?$/, '/')}${path.replace(/^\//, '')}`;
}

const MANIFEST_URL = () => dataUrl('data/crop_mix/manifest.json');
const CORE_URL = () => dataUrl('data/crop_mix/core.json');
const LEGACY_URL = () => dataUrl('data/crop_mix_ap_tg.json');

/** Sync accessor for tests / golden harness that inject filesystem JSON. */
export function setCropMixData(data) {
  MIX = data || MIX;
  _rowsByMandal = null;
}

/** Clear module loader state between feasibility harness tests. */
export function resetCropMixLoaderForTests() {
  MIX = {
    version: 'crop-mix-pending',
    sources: [],
    method: 'Crop mix JSON not loaded yet',
    contractTargetAcres: 1298,
    backupSharePct: 20,
    cropInputs: {},
    rows: [],
  };
  _rowsByMandal = null;
  _loadPromise = null;
}

export async function loadCropMix(fetchImpl = fetch, place = null) {
  const wantKey = place?.district ? districtKeyFromPlace(place.state, place.district) : null;
  if (MIX.rows?.length && (!wantKey || MIX._district === wantKey)) return MIX;
  if (MIX._missingDistrictFile && wantKey && MIX._district === wantKey) return MIX;
  if (_loadPromise && !place?.district) return _loadPromise;
  const run = async () => {
    try {
      let core = null;
      try {
        const mr = await fetchImpl(MANIFEST_URL());
        if (mr.ok) {
          const manifest = await mr.json();
          const cr = await fetchImpl(CORE_URL());
          if (!cr.ok) throw new Error(`crop_mix core ${cr.status}`);
          core = await cr.json();
          const { key, entry, missing } = resolveCropMixDistrict(place?.state, place?.district, manifest);
          let rows = [];
          if (!missing && entry?.file) {
            const dr = await fetchImpl(dataUrl(`data/crop_mix/${entry.file}`));
            if (dr.ok) rows = (await dr.json()).rows || [];
            else console.warn(`crop mix district file missing on disk: ${entry.file}`);
          } else if (missing && place?.district) {
            console.warn(`crop mix: no manifest entry for district key ${key} (${place.district})`);
          }
          MIX = {
            ...core,
            rows,
            _district: key,
            _missingDistrictFile: missing,
            ...(missing ? { method: `No crop mix file for ${key} (district ${place?.district || 'unknown'})` } : {}),
          };
          _rowsByMandal = null;
          return MIX;
        }
      } catch { /* fall through to legacy monolith */ }
      const r = await fetchImpl(LEGACY_URL());
      if (!r.ok) throw new Error(`crop_mix HTTP ${r.status}`);
      MIX = await r.json();
      MIX._district = 'legacy';
      _rowsByMandal = null;
    } catch (e) {
      console.warn('crop mix load failed', e?.message || e);
    }
    return MIX;
  };
  if (place?.district) return run();
  if (!_loadPromise) _loadPromise = run();
  return _loadPromise;
}

export const CROP_MIX_DATA = new Proxy({}, {
  get(_, prop) { return MIX[prop]; },
});

export function cropInputs(overrides = {}) {
  const base = structuredClone(MIX.cropInputs || {});
  const o = overrides.cropInputs || overrides;
  for (const [crop, patch] of Object.entries(o || {})) {
    if (!base[crop] || !patch || typeof patch !== 'object') continue;
    Object.assign(base[crop], patch);
  }
  return base;
}

function index() {
  if (_rowsByMandal) return _rowsByMandal;
  const m = new Map();
  for (const r of MIX.rows || []) {
    const key = `${r.state}|${r.district}|${r.mandal}`;
    if (!m.has(key)) m.set(key, []);
    m.get(key).push(r);
  }
  _rowsByMandal = m;
  return m;
}

/** Cell → mandal cropland inside radius (from Napier grid cells = WorldCover acres). */
export function mandalCroplandInRing(cells = [], pt, radiusKm) {
  const by = new Map();
  for (const c of cells) {
    const lon = c.lon ?? c.lng;
    const lat = c.lat;
    if (!fin(lon) || !fin(lat)) continue;
    if (km(pt, [lon, lat]) > radiusKm) continue;
    const mandal = (c.mandal || '').trim();
    const district = (c.district || '').trim();
    const state = (c.state || '').trim();
    if (!mandal || !district) continue;
    const key = `${state}|${district}|${mandal}`;
    const acres = num(c.cropland_acres, 0);
    const cur = by.get(key) || { state, district, mandal, wcInRing: 0, wcMandal: 0 };
    cur.wcInRing += acres;
    by.set(key, cur);
  }
  const idx = index();
  for (const [key, cur] of by) {
    const sample = (idx.get(key) || [])[0];
    cur.wcMandal = num(sample?.wcCroplandAcres, cur.wcInRing);
    if (!(cur.wcMandal > 0)) cur.wcMandal = cur.wcInRing;
  }
  return [...by.values()];
}

function allocateRows(mandalShares, seasonFilter = null) {
  const idx = index();
  const out = [];
  for (const m of mandalShares) {
    const key = `${m.state}|${m.district}|${m.mandal}`;
    const share = m.wcMandal > 0 ? m.wcInRing / m.wcMandal : 0;
    for (const r of idx.get(key) || []) {
      if (seasonFilter && r.season !== seasonFilter) continue;
      const acres = r.acres == null ? null : r.acres * share;
      out.push({
        ...r,
        acres: acres == null || !fin(acres) ? null : +acres.toFixed(2),
        ringShare: +share.toFixed(4),
        wcInRing: +m.wcInRing.toFixed(1),
      });
    }
  }
  return out;
}

function aggregateCrops(rows) {
  const map = new Map();
  let total = 0;
  let anyOfficial = false;
  let anyEstimated = false;
  let anyUnverified = false;
  for (const r of rows) {
    if (r.acres == null || !fin(r.acres)) {
      anyUnverified = true;
      continue;
    }
    const k = `${r.crop}|${r.season}`;
    const cur = map.get(k) || {
      crop: r.crop, season: r.season, acres: 0,
      source: r.source, year: r.year, status: r.status, method: r.method,
    };
    cur.acres += r.acres;
    if (r.status === 'official') anyOfficial = true;
    else if (r.status === 'estimated') anyEstimated = true;
    else anyUnverified = true;
    if (cur.status === 'official' && r.status !== 'official') cur.status = r.status;
    map.set(k, cur);
  }
  const list = [...map.values()].map(x => ({ ...x, acres: +x.acres.toFixed(1) }));
  total = list.reduce((s, x) => s + x.acres, 0);
  for (const x of list) x.share = total > 0 ? x.acres / total : null;
  list.sort((a, b) => b.acres - a.acres);
  const status = anyUnverified && !list.length ? 'unverified'
    : anyUnverified ? 'estimated'
    : anyEstimated ? 'estimated'
    : anyOfficial ? 'official' : 'unverified';
  return { rows: list, totalAcres: +total.toFixed(1), status };
}

/** Full crop-mix insight model for a pin. */
export function cropMixForPin(pt, I = {}, estimates = {}, place = {}, opts = {}) {
  const cells = estimates.napierGrid?.cells
    || estimates.napierGrid?.zone?.cells
    || [];
  const inputs = cropInputs(I);
  const rings = {};
  for (const radiusKm of [10, 25]) {
    const shares = mandalCroplandInRing(cells, pt, radiusKm);
    const allocated = allocateRows(shares);
    const agg = aggregateCrops(allocated);
    rings[radiusKm] = {
      radiusKm,
      ...agg,
      mandals: shares.length,
      source: MIX.sources?.[0]?.source || 'crop_mix_ap_tg',
      year: MIX.sources?.[0]?.year || MIX.asOf,
      method: MIX.method,
    };
  }

  const napierNet = fin(opts.napierNetPerAcre) ? opts.napierNetPerAcre
    : fin(estimates.farmerEconomics?.zoneNapier?.netPerAcre) ? estimates.farmerEconomics.zoneNapier.netPerAcre
    : num(I.napierYield, 150) * num(I.feedstockRates?.napier?.price, 800) - 45_000;

  const byCrop = new Map();
  for (const r of rings[10].rows) {
    const cur = byCrop.get(r.crop) || { crop: r.crop, acres: 0, net: inputs[r.crop]?.netInrPerAcre, meta: inputs[r.crop] };
    cur.acres += r.acres;
    byCrop.set(r.crop, cur);
  }
  const CONTRACT_TARGET = MIX.contractTargetAcres || 1298;
  const BACKUP_PCT = MIX.backupSharePct || 20;
  const switchBands = { ge13: 0, mid: 0, lt10: 0, rows: [] };
  for (const row of byCrop.values()) {
    const net = num(row.net, NaN);
    const ratio = fin(net) && net > 0 ? napierNet / net : null;
    const band = !fin(ratio) ? 'unverified'
      : ratio >= 1.3 ? 'ge13'
      : ratio >= 1.0 ? 'mid'
      : 'lt10';
    if (band === 'ge13') switchBands.ge13 += row.acres;
    else if (band === 'mid') switchBands.mid += row.acres;
    else if (band === 'lt10') switchBands.lt10 += row.acres;
    switchBands.rows.push({
      crop: row.crop,
      acres: +row.acres.toFixed(1),
      cropNet: fin(net) ? net : null,
      napierNet: +napierNet.toFixed(0),
      ratio: fin(ratio) ? +ratio.toFixed(3) : null,
      band,
      netMeta: row.meta?.net || { status: 'unverified' },
    });
  }
  switchBands.ge13 = +switchBands.ge13.toFixed(1);
  switchBands.mid = +switchBands.mid.toFixed(1);
  switchBands.lt10 = +switchBands.lt10.toFixed(1);
  switchBands.contractTargetAcres = CONTRACT_TARGET;
  switchBands.vsTarget = {
    ge13: CONTRACT_TARGET > 0 ? switchBands.ge13 / CONTRACT_TARGET : null,
    ge10: CONTRACT_TARGET > 0 ? (switchBands.ge13 + switchBands.mid) / CONTRACT_TARGET : null,
  };

  const needT = estimates.napierGrid?.need?.tYr
    || estimates.guarantee?.need?.tYr
    || null;
  const backupTargetT = fin(needT) ? needT * (BACKUP_PCT / 100) : null;
  const residueRows = [];
  let residueT = 0;
  const byCrop25 = new Map();
  for (const r of rings[25].rows) {
    byCrop25.set(r.crop, (byCrop25.get(r.crop) || 0) + r.acres);
  }
  for (const [crop, acres] of byCrop25) {
    const inp = inputs[crop] || {};
    const y = inp.productYieldTAcre;
    const rpr = inp.residueToProductRatio;
    const surplus = inp.surplusShare;
    const usable = inp.cbgFeed;
    let t = null;
    if (usable && fin(y) && fin(rpr) && fin(surplus)) {
      t = acres * y * rpr * surplus;
      residueT += t;
    }
    residueRows.push({
      crop, acres: +acres.toFixed(1), tYr: t == null ? null : +t.toFixed(0),
      usable: !!usable,
      rprMeta: inp.rpr || { status: 'unverified' },
      surplusMeta: inp.surplus || { status: 'unverified' },
      yieldMeta: inp.yieldMeta || { status: 'unverified' },
      status: t == null ? 'unverified' : (inp.rpr?.status || 'estimated'),
    });
  }
  residueRows.sort((a, b) => (b.tYr || 0) - (a.tYr || 0));

  let lfomAcres = 0;
  const lfomRows = [];
  for (const [crop, acres] of byCrop25) {
    const inp = inputs[crop] || {};
    if (inp.takesLiquidManure) {
      lfomAcres += acres;
      lfomRows.push({ crop, acres: +acres.toFixed(1), meta: inp.lfomMeta });
    }
  }
  const lfomNeed = estimates.lfom?.landNeededAcres ?? null;

  // Weight only crops that have a net; report acre coverage of the 10 km mix.
  let wNet = 0, wAc = 0, allAc = 0;
  const mixForEcon = [];
  for (const row of byCrop.values()) {
    if (!(row.acres > 0)) continue;
    allAc += row.acres;
    const net = num(row.net, NaN);
    if (!fin(net)) continue;
    wNet += net * row.acres;
    wAc += row.acres;
    mixForEcon.push({ crop: row.crop, acres: row.acres, netInrPerAcre: net, status: row.meta?.net?.status || 'unverified' });
  }
  const weightedNet = wAc > 0 ? wNet / wAc : null;
  const coversPct = allAc > 0 ? (100 * wAc) / allAc : null;
  const lowCoverage = fin(coversPct) && coversPct < 70;
  // <70% coverage → treat as estimate with a ±20% net range for scoring.
  const netLow = fin(weightedNet) && lowCoverage ? weightedNet * 0.8 : weightedNet;
  const netHigh = fin(weightedNet) && lowCoverage ? weightedNet * 1.2 : weightedNet;
  const mixStatus = !mixForEcon.length ? 'unverified'
    : lowCoverage ? 'estimated'
    : mixForEcon.every(c => c.status === 'official') ? 'official'
    : mixForEcon.some(c => c.status === 'unverified') ? 'estimated'
    : 'estimated';

  return {
    version: MIX.version,
    sources: MIX.sources,
    method: MIX.method,
    inputs,
    rings,
    switchBands,
    residue: {
      rows: residueRows,
      totalTYr: +residueT.toFixed(0),
      backupTargetT: backupTargetT == null ? null : +backupTargetT.toFixed(0),
      backupSharePct: BACKUP_PCT,
      coverage: fin(backupTargetT) && backupTargetT > 0 ? residueT / backupTargetT : null,
      status: residueRows.some(r => r.tYr != null) ? 'estimated' : 'unverified',
    },
    lfom: {
      acres: +lfomAcres.toFixed(1),
      rows: lfomRows,
      landNeededAcres: lfomNeed,
      coverage: fin(lfomNeed) && lfomNeed > 0 ? lfomAcres / lfomNeed : null,
      status: lfomRows.length ? 'estimated' : 'unverified',
      source: estimates.lfom?.source || 'LFOM factor',
    },
    farmerMix10: {
      weightedNetInrPerAcre: weightedNet == null ? null : +weightedNet.toFixed(0),
      weightedNetLow: netLow == null ? null : +netLow.toFixed(0),
      weightedNetHigh: netHigh == null ? null : +netHigh.toFixed(0),
      acres: +wAc.toFixed(1),
      acresAll: +allAc.toFixed(1),
      coversPct: coversPct == null ? null : +coversPct.toFixed(1),
      lowCoverage,
      crops: mixForEcon,
      napierNetPerAcre: +napierNet.toFixed(0),
      zoneRatio: fin(weightedNet) && weightedNet > 0 ? napierNet / weightedNet : null,
      zoneRatioLow: fin(netHigh) && netHigh > 0 ? napierNet / netHigh : null,
      zoneRatioHigh: fin(netLow) && netLow > 0 ? napierNet / netLow : null,
      status: mixStatus,
    },
  };
}
