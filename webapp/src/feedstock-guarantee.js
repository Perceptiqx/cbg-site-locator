/**
 * Prompt C — feedstock guarantee card (To-do).
 * Numbers auto-calculated; per-item status not_started / in_progress / done saved with the site.
 */
import { CASHFLOW } from './config/model-config.js';
import { feedstockNeed } from './napier-grid.js';
import { napierBookFor } from './napier-book.js';

export const GUARANTEE_STATUSES = ['not_started', 'in_progress', 'done'];
export const GUARANTEE_ITEMS = [
  'contractedArea', 'captiveLand', 'assuredWater', 'priceFormula',
  'harvestCalendar', 'silageBuffer', 'backupFeedstock', 'plantingTimeline', 'qualitySpec',
];

const fin = Number.isFinite;
const num = (v, d = 0) => (fin(+v) ? +v : d);

/** Defaults / planning priors for guarantee inputs (editable on the card). */
export function guaranteeDefaults(I = {}) {
  return {
    captiveLandSharePct: num(I.captiveLandSharePct, 25), // 20–30% of acres needed
    cutIntervalDays: num(I.cutIntervalDays, 52), // 45–60
    silageBufferDays: num(I.silageBufferDays, 75), // 60–90
    silageDensityKgM3: num(I.silageDensityKgM3, 650),
    backupFeedstockSharePct: num(I.backupFeedstockSharePct, 20),
    settsPerAcre: num(I.settsPerAcre, 10000),
    dryMatterLowPct: num(I.dryMatterLowPct, 18),
    dryMatterHighPct: num(I.dryMatterHighPct, 22),
    harvestAgeDays: num(I.harvestAgeDays, 50),
    whoPaysHarvest: I.whoPaysHarvest || 'plant',
    whoPaysTransport: I.whoPaysTransport || 'plant',
    priceEscalationRule: I.priceEscalationRule || 'ACP-linked +3%/yr after fixed period',
  };
}

export function guaranteeStatuses(I = {}) {
  const raw = I.guaranteeStatus && typeof I.guaranteeStatus === 'object' ? I.guaranteeStatus : {};
  return Object.fromEntries(GUARANTEE_ITEMS.map(k => {
    const v = raw[k];
    return [k, GUARANTEE_STATUSES.includes(v) ? v : 'not_started'];
  }));
}

/** Assured-water share of zone acres with water factor ≈ 1.0. */
export function assuredWaterShare(zone) {
  const cells = zone?.cells || [];
  if (!cells.length) return null;
  let w1 = 0, tot = 0;
  for (const c of cells) {
    const a = fin(c.effectiveAcres) ? c.effectiveAcres : (fin(c.suitableAcres) ? c.suitableAcres : 0);
    tot += a;
    if (num(c.factors?.water, 0) >= 0.999) w1 += a;
  }
  return tot > 0 ? w1 / tot : null;
}

/** 12-month staggered supply chart (equal share of annual need). */
export function supplyCalendar(needTYr, days = 330) {
  const daily = needTYr / Math.max(1, days);
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    t: daily * (days / 12),
    label: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i],
  }));
  return { dailyT: daily, months };
}

/**
 * Build guarantee card model from inputs + Napier grid + book.
 * @param {object} I normalised inputs (may carry guaranteeStatus, fieldPlots)
 * @param {object} estimates estimateSite bag (napierGrid, procurement)
 * @param {object} [place] live.place for district
 */
export function buildGuarantee(I, estimates = {}, place = {}) {
  const need = estimates.napierGrid?.need || feedstockNeed(I);
  const G = estimates.napierGrid || {};
  const zone = G.zone || {};
  const D = guaranteeDefaults(I);
  const book = napierBookFor(I, estimates.procurement);
  const acresNeeded = need.acresNeeded;
  const contractedTarget = acresNeeded * 1.25;
  const captiveLow = acresNeeded * 0.20;
  const captiveHigh = acresNeeded * 0.30;
  const captiveTarget = acresNeeded * (D.captiveLandSharePct / 100);
  const waterShare = assuredWaterShare(zone);
  const field = summariseFieldPlots(I.fieldPlots || []);
  const contractedAcres = field.signedAcres;
  const cal = supplyCalendar(need.tYr, need.days || I.days || 330);
  const silageT = D.silageBufferDays * cal.dailyT;
  const silageM3 = silageT * 1000 / Math.max(1, D.silageDensityKgM3);
  const cod = CASHFLOW.codAssumed || '2028-04-01';
  const plantStart = shiftMonths(cod, -9);
  const setts = acresNeeded * D.settsPerAcre;
  const statuses = guaranteeStatuses(I);

  return {
    need,
    defaults: D,
    statuses,
    contractedArea: {
      targetAcres: contractedTarget,
      signedAcres: contractedAcres,
      progress: contractedTarget > 0 ? contractedAcres / contractedTarget : 0,
    },
    captiveLand: { lowAcres: captiveLow, highAcres: captiveHigh, targetAcres: captiveTarget, sharePct: D.captiveLandSharePct },
    assuredWater: { share: waterShare, zoneAcres: zone.suitableAcres ?? null },
    priceFormula: {
      farmGatePerT: book.basis.farmGatePerT,
      escalation: D.priceEscalationRule,
      whoPaysHarvest: D.whoPaysHarvest,
      whoPaysTransport: D.whoPaysTransport,
      mode: book.basis.mode,
    },
    harvestCalendar: {
      cutIntervalDays: D.cutIntervalDays,
      dailyT: cal.dailyT,
      months: cal.months,
      villages: (G.villages || []).slice(0, 10),
    },
    silageBuffer: { days: D.silageBufferDays, tonnes: silageT, densityKgM3: D.silageDensityKgM3, pitM3: silageM3 },
    backupFeedstock: { sharePct: D.backupFeedstockSharePct, feeds: ['paddy straw', 'press mud', 'POME/EFB'] },
    plantingTimeline: { cod, plantStart, settsPerAcre: D.settsPerAcre, settsTotal: setts, acresNeeded },
    qualitySpec: {
      dryMatterLowPct: D.dryMatterLowPct,
      dryMatterHighPct: D.dryMatterHighPct,
      harvestAgeDays: D.harvestAgeDays,
      weighbridge: true,
    },
    field,
    district: place.district || null,
  };
}

function shiftMonths(isoDate, deltaMonths) {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setMonth(d.getMonth() + deltaMonths);
  return d.toISOString().slice(0, 10);
}

export function summariseFieldPlots(plots = []) {
  const list = Array.isArray(plots) ? plots : [];
  let signedAcres = 0;
  const withYield = [];
  for (const p of list) {
    const acres = num(p.acres, 0);
    if (p.signedDate) signedAcres += acres;
    const cuts = Array.isArray(p.cuts) ? p.cuts : [];
    const tonnes = cuts.reduce((s, c) => s + num(c.tonnes, 0), 0);
    if (cuts.length >= 3 && acres > 0) {
      // Approximate annualised yield from cut span if planting/first cut known; else tonnes × (365/span).
      const yieldTAcreYr = tonnes / acres; // caller may refine; median across plots uses this planning proxy
      withYield.push({ ...p, acres, cuts: cuts.length, tonnes, yieldTAcreYr });
    }
  }
  const yields = withYield.map(p => p.yieldTAcreYr).filter(fin).sort((a, b) => a - b);
  const median = yields.length
    ? (yields.length % 2 ? yields[(yields.length - 1) / 2] : (yields[yields.length / 2 - 1] + yields[yields.length / 2]) / 2)
    : null;
  return {
    nPlots: list.length,
    signedAcres,
    plotsWith3Cuts: withYield.length,
    medianYieldTAcreYr: median,
    planningYield: 150,
    offerActualYield: median != null,
    yieldPlots: withYield,
  };
}
