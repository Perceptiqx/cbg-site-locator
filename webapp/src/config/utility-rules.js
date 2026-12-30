// Utility rules and connection-cost allowances used by the power model.
// Model 8.7: HT tariffs live in public/data/state_tariffs.json (do not invent rates).
import TARIFFS from '../../public/data/state_tariffs.json' with { type: 'json' };

export const RULES_CHECKED = '2026-12-10';

// Common-feeder supply voltage by contracted demand. `alternatives` are permitted under stated conditions
// and are compared, never chosen silently.
export const SUPPLY_VOLTAGE_RULES = {
  Telangana: {
    verified: true,
    source: 'TGSPDCL GTCS consolidated as on 01.03.2019, clauses 3.2.2.1–3.2.2.3 (adopted by TGERC Regulation 1 of 2014); TS-iPASS Annexure-II',
    url: 'https://www.tgsouthernpower.org/resources/PDF/Tarrif_Regulations/GTCS%20Consolidated%20version%20as%20on%2001-03-2019.pdf',
    bands: [
      { maxKva: 1500, kv: 11, alternatives: [] },
      { maxKva: 5000, kv: 33, alternatives: [11], altMaxKva: 2500, altAsset: 'substation', note: '11 kV is allowed up to 2,500 kVA only on an exclusive feeder from the substation, paid for in full by the consumer' },
    ],
  },
  'Andhra Pradesh': {
    verified: true,
    source: 'APERC Retail Supply Tariff Order FY2025-26 (20.02.2025), Chapter XI Part B clause 6.1(1); Model 8.7 screening switches to 33 kV above 1,500 kVA',
    url: 'https://aperc.gov.in/page/Tariff_Orders',
    bands: [
      { maxKva: 1500, kv: 11, alternatives: [33], note: 'GTCS clause 3.2.2.1 (APCPDCL consolidation, 13.04.2018) also lists 33 kV up to 1,500 kVA' },
      { maxKva: 5000, kv: 33, alternatives: [], note: 'Model 8.7 screening: contracted demand above 1,500 kVA uses 33 kV at the full raw kVA' },
    ],
  },
};

function buildHtTariffs(doc = TARIFFS) {
  const out = {};
  for (const [state, row] of Object.entries(doc.states || {})) {
    const byKv = {};
    for (const [kv, t] of Object.entries(row.byKv || {})) {
      byKv[+kv] = {
        energy: t.energy,
        unit: t.unit || 'kVAh',
        demand: t.demand,
        todAdjust: t.todAdjust || 0,
        customerChargeMonth: t.customerChargeMonth ?? null,
        energyStatus: t.energyStatus || (row.verified ? 'verified' : 'unverified'),
        energyNote: t.energyNote || null,
      };
    }
    out[state] = {
      verified: row.verified === true && Object.values(byKv).every(t => t.energyStatus !== 'unverified'),
      category: row.category,
      order: row.order,
      effective: row.effective,
      url: row.url,
      byKv,
      demandVerified: row.demandVerified ?? (row.verified === true),
      billingDemandFloorShare: row.billingDemandFloorShare ?? 0.8,
      reference: row.reference || null,
      status: row.status || (row.verified ? 'verified' : 'unverified'),
      excluded: row.excluded || '',
    };
  }
  return out;
}

/** HT industrial tariff. energy is ₹ per billing unit (kVAh); demand ₹/kVA/month. */
export const HT_TARIFFS = buildHtTariffs();
export const STATE_TARIFFS = TARIFFS;
export const POWER_FACTOR_DEFAULT = TARIFFS.powerFactorDefault ?? 0.95;
export const CONTRACTED_KVA_PER_TPD = TARIFFS.contractedKvaPerTpd ?? 130;
export const CONTRACTED_KVA_CAP_11KV = TARIFFS.contractedKvaCap11kv ?? 1500;

// Development charges (non-refundable, ₹/kVA of contracted demand) and initial security deposit (refundable).
export const DEVELOPMENT_CHARGES = {
  Telangana: { 11: 1200, 33: 1200, gstPct: 18, source: 'TGERC Regulation 4 of 2013 (TGSPDCL schedule)', url: 'https://tgsouthernpower.org/resources/PDF/Tarrif_Regulations/DevChargesandSecDep.pdf' },
  'Andhra Pradesh': { 11: 1800, 33: 1500, gstPct: 0, source: 'APERC Regulation 6 of 2021 (APCPDCL schedule)', url: 'https://apcpdcl.in/faqs.php' },
};
// ₹500/kVA per shift of contracted demand for HT industry in both states; three shifts assumed for a 24-hour plant (inference).
export const SECURITY_DEPOSIT = { perKvaPerShift: 500, shifts: 3, note: '₹500/kVA per shift (Regulation 6 of 2004 as amended); three shifts assumed for continuous operation' };

// Project planning allowances (lakh INR unless stated). Not DISCOM estimates; replace with a quotation.
export const CONNECTION_COSTS = {
  11: {
    overheadLakhKm: [10, 6, 20], undergroundLakhKm: [45, 30, 70], lineTapLakh: [3, 2, 6], substationBayLakh: [15, 8, 30],
    consumerFixedLakh: 10, consumerPerKvaLakh: 0.02, crossingLakh: 2, reinforcementLakh: [0, 0, 25], leadMonths: [6, 4, 9],
    status: 'unverified',
    source: 'Planning allowance for 11 kV overhead extension; not a DISCOM quotation',
  },
  33: {
    overheadLakhKm: [18, 12, 35], undergroundLakhKm: [80, 55, 120], lineTapLakh: [6, 4, 12], substationBayLakh: [40, 25, 70],
    consumerFixedLakh: 25, consumerPerKvaLakh: 0.025, crossingLakh: 4, reinforcementLakh: [0, 0, 60], leadMonths: [10, 8, 15],
    status: 'unverified',
    source: 'Planning allowance for 33 kV overhead extension (Model 8.7); not a DISCOM quotation — confirm with APCPDCL/TGSPDCL',
  },
  depositPerKvaInr: [1500, 500, 3000],
  routeFactor: 1.35,
  crossingsPerKm: 0.5,
  undergroundExtraMonths: 2,
  sourceAgeYearsStale: 5,
};

/** Verified voltage rule for a load, or null when no verified rule applies. */
export function requiredVoltage(state, kva) {
  const rule = SUPPLY_VOLTAGE_RULES[state];
  if (!rule?.verified || !rule.bands?.length) return null;
  const band = rule.bands.find(b => kva <= b.maxKva);
  if (!band) return null;
  const alternatives = band.altMaxKva && kva > band.altMaxKva ? [] : band.alternatives || [];
  return { kv: band.kv, alternatives, altAsset: band.altAsset || null, note: band.note || '', maxKva: band.maxKva, rule };
}

/** Contract demand (kVA): 130 × TPD. Above 1,500 kVA → 33 kV at the full raw value (not capped). */
export function contractedKva(tpd, { perTpd = CONTRACTED_KVA_PER_TPD, cap11 = CONTRACTED_KVA_CAP_11KV } = {}) {
  const raw = Math.max(0, (+tpd || 0) * perTpd);
  const above = raw > cap11;
  return { raw, kva: raw, above11kvCap: above, kv: above ? 33 : 11 };
}
