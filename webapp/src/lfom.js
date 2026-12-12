// Model 8.9 liquid manure (LFOM) land factor: mass balance → land need → share of cultivated land.
import { FOM_MARKET, LFOM } from './config/model-config.js';
import { landAccount, landAreaAt } from './land-accounts.js';
import { processLoad } from './power-load.js';

const ACRES_PER_HA = 2.471;
const fin = Number.isFinite;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lin = (x, good, bad) => Math.max(0, Math.min(1, (bad - x) / (bad - good)));

/** Gas density kg/Nm³ at the modelled CH₄ mole share (balance CO₂). */
export function biogasDensityKgNm3(ch4Share, cfg = LFOM) {
  const ch4 = clamp(ch4Share, 0.4, 0.75);
  return ch4 * cfg.ch4DensityKgNm3 + (1 - ch4) * cfg.co2DensityKgNm3;
}

/**
 * LFOM mass balance and land need for one plant.
 * Solid FOM uses the existing 3.2 kg FOM / kg CBG rule.
 * Surplus m³/yr assumes liquid density ≈ 1 t/m³.
 */
export function lfomBalance(I = {}, live = {}, cfg = LFOM) {
  const load = processLoad(I);
  const feedTDay = load.feedTDay || 0;
  const ch4 = Math.max(0.4, Math.min(0.75, (I.biogasCh4Pct || 55) / 100));
  const rawNm3Day = load.rawBiogasNm3Day || 0;
  const density = biogasDensityKgNm3(ch4, cfg);
  const biogasTDay = rawNm3Day * density / 1000;
  const wetDigestateTDay = feedTDay - biogasTDay;
  const solidFomTDay = (I.tpd || 0) * (FOM_MARKET.kgPerKgCbg ?? 3.2);
  const liquidTDay = wetDigestateTDay - solidFomTDay;
  const recycleShare = fin(I.lfomRecycleShare) ? clamp(I.lfomRecycleShare, 0, 1)
    : fin(I.lfomRecycleSharePct) ? clamp(I.lfomRecycleSharePct / 100, 0, 1)
    : cfg.recycleShare;
  const days = I.days || 330;
  const util = (I.utilisationPct ?? 90) / 100;
  const surplusM3Yr = Math.max(0, liquidTDay) * (1 - recycleShare) * days * util;
  const doseLHa = fin(I.lfomDoseLHa) ? I.lfomDoseLHa : cfg.doseLHa;
  const appsPerCrop = fin(I.lfomAppsPerCrop) ? I.lfomAppsPerCrop : cfg.appsPerCrop;
  const cropsPerYear = fin(I.lfomCropsPerYear) ? I.lfomCropsPerYear : cfg.cropsPerYear;
  const m3PerHaYr = (doseLHa / 1000) * appsPerCrop * cropsPerYear;
  const landNeededHa = m3PerHaYr > 0 ? surplusM3Yr / m3PerHaYr : 0;
  const landNeededAcres = landNeededHa * ACRES_PER_HA;

  const interested = (+I.conv?.[40] || 0) / 100;
  const shareAt = (radiusKm) => {
    const got = landAreaAt(live.land?.byRadius, radiusKm);
    const acct = landAccount(got?.area, radiusKm, interested, got);
    const cultivatedAcres = acct.cultivatedAcres.base;
    const cultivatedHa = cultivatedAcres / ACRES_PER_HA;
    const share = cultivatedHa > 0 ? landNeededHa / cultivatedHa : null;
    return { radiusKm, cultivatedAcres, cultivatedHa, share, observed: acct.observed, landAccounting: acct };
  };
  const at25 = shareAt(25);
  const at50 = shareAt(50);
  const share25 = at25.share;
  const share50 = at50.share;
  const scale = cfg.scoreScale || { good: 0.10, bad: 0.60 };
  const score = fin(share25) ? lin(share25, scale.good, scale.bad) : null;
  const band = lfomBand(share25, score);

  const recycledTDay = Math.max(0, liquidTDay) * recycleShare;
  // Liquid density ≈ 1 t/m³ → m³/day aliases for the single Model 9.0 mass balance.
  const liquidM3Day = Math.max(0, liquidTDay);
  const recycledM3Day = recycledTDay;
  return {
    feedTDay, rawNm3Day, ch4Share: ch4, densityKgNm3: density, biogasTDay,
    wetDigestateTDay, wetTDay: wetDigestateTDay,
    solidFomTDay, totalSolidsTDay: solidFomTDay,
    liquidTDay, liquidM3Day, recycleShare,
    recycledTDay, recycledM3Day,
    surplusM3Yr, doseLHa, appsPerCrop, cropsPerYear, m3PerHaYr,
    landNeededHa, landNeededAcres,
    share25, share50, at25, at50, score, band,
    source: cfg.source || 'ICAR package of practices for liquid manure / FYM on fodder crops',
  };
}

/**
 * Model 9.0 single digestate mass balance (t/day wet, total solids, liquid m³/day, recycled m³/day).
 * Feeds fertiliser income, LFOM land and fresh water make-up.
 */
export function digestateMassBalance(I = {}, live = {}, cfg = LFOM) {
  return lfomBalance(I, live, cfg);
}

/** Band words by surplus share of cultivated land (Model 8.9). */
export function lfomBand(share, score01 = null) {
  if (!fin(share)) return { id: 'unknown', label: '—' };
  if (share >= 0.60) return { id: 'problem', label: 'Problem' };
  if (share >= 0.30) return { id: 'watch', label: 'Watch' };
  // < 30%: Good/Strong from the factor score.
  const s100 = fin(score01) ? score01 * 100 : lin(share, 0.10, 0.60) * 100;
  if (s100 >= 80) return { id: 'strong', label: 'Strong' };
  return { id: 'good', label: 'Good' };
}

/** Score factor row for feedstockFactors85. */
export function lfomFactor(L, weight = 15) {
  if (!L || !fin(L.score)) {
    return { label: 'Liquid manure land', weight, value: 0.5, known: false, basis: 'LFOM land share unresolved — cultivated land or mass balance unavailable.' };
  }
  const pct = Math.round(L.share25 * 100);
  const acres = Math.round(L.landNeededAcres);
  return {
    label: 'Liquid manure land',
    weight,
    value: L.score,
    known: true,
    basis: `Surplus LFOM ${Math.round(L.surplusM3Yr).toLocaleString('en-IN')} m³/yr needs ${acres.toLocaleString('en-IN')} acres (${pct}% of cultivated land within 25 km; ${fin(L.share50) ? Math.round(L.share50 * 100) : '—'}% within 50 km). ≤10% → 100, ≥60% → 0.`,
    lfom: L,
  };
}
