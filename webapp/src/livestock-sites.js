// Cow-dung supply from mapped goshalas, dairy farms and cattle sheds. Pure functions.
// OpenStreetMap marks the site, not the herd. Herd size, collectable share and the share an owner would sell are
// planning priors (library constant livestock_sites, status estimated). Mapped sites are a floor: OSM is incomplete.
import { LIVESTOCK_SITES } from './config/model-config.js';
import { FEEDSTOCKS } from './engine.js';
import { LIVESTOCK_LABEL } from '../shared/livestock-classify.js';

export { LIVESTOCK_LABEL };
const DAYS = 365;

export function dungKgPerHeadDay(kind, cfg = LIVESTOCK_SITES, feeds = FEEDSTOCKS) {
  const k = feeds.find(f => f.id === 'cattle_dung')?.kg_per_animal_day || { cattle: 10, buffalo: 15 };
  const s = cfg.cattleShare[kind] ?? 0.6;
  return s * k.cattle + (1 - s) * k.buffalo;
}

/** One site: herd, dung and procurable tonnes per year, each as base / low / high. A tagged capacity replaces the herd prior. */
export function siteSupply(site, cfg = LIVESTOCK_SITES) {
  const kind = cfg.headPerSite[site.kind] ? site.kind : 'cattle_shed';
  const prior = cfg.headPerSite[kind], coll = cfg.collectableShare[kind], proc = cfg.procurableShare, kg = dungKgPerHeadDay(kind, cfg);
  const observed = Number.isFinite(site.head) && site.head > 0;
  const head = observed ? { base: site.head, low: site.head * 0.8, high: site.head * 1.2 } : { base: prior.base, low: prior.low, high: prior.high };
  const t = k => head[k] * kg * DAYS / 1000 * coll[k] * proc[k];
  return { ...site, kind, headObserved: observed, head, kgPerHeadDay: kg, dungT: { base: t('base'), low: t('low'), high: t('high') } };
}

/** Sites inside the supply radius with their dung, plus totals and the CBG they could support at the cattle_dung ratio. */
export function livestockSupply(sites = [], radiusKm = 25, cfg = LIVESTOCK_SITES, feeds = FEEDSTOCKS) {
  const rows = (sites || []).filter(s => Number.isFinite(s?.d) && s.d <= radiusKm).map(s => siteSupply(s, cfg)).sort((a, b) => a.d - b.d);
  const sum = (f, k) => rows.reduce((a, r) => a + f(r)[k], 0);
  const annualT = { base: sum(r => r.dungT, 'base'), low: sum(r => r.dungT, 'low'), high: sum(r => r.dungT, 'high') };
  const head = { base: sum(r => r.head, 'base'), low: sum(r => r.head, 'low'), high: sum(r => r.head, 'high') };
  const ratio = feeds.find(f => f.id === 'cattle_dung')?.t_per_tpd_cbg || 50;
  const tpd = k => annualT[k] / (ratio * 330);
  const byKind = Object.fromEntries(Object.keys(cfg.headPerSite).map(k => [k, { count: rows.filter(r => r.kind === k).length, annualT: rows.filter(r => r.kind === k).reduce((a, r) => a + r.dungT.base, 0) }]));
  return { rows, count: rows.length, radiusKm, head, annualT, ratio, tpdCbg: { base: tpd('base'), low: tpd('low'), high: tpd('high') }, byKind, observedHeadSites: rows.filter(r => r.headObserved).length };
}

/** District row from the Livestock Census snapshot (data.byDistrict keyed "state|district"), or null. */
export function censusFor(snapshotData, place) {
  const norm = s => String(s || '').toLowerCase().replace(/\bdistrict\b/g, '').replace(/\s+/g, ' ').trim();
  const rows = Object.values(snapshotData?.byDistrict || {});
  const d = norm(place?.district), s = norm(place?.state);
  if (!d) return null;
  return rows.find(r => norm(r.district) === d && (!s || norm(r.state) === s)) || rows.find(r => norm(r.district) === d) || null;
}
