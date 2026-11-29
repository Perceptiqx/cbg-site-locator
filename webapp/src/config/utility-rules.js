// Utility rules and connection-cost allowances used by the power model.
// verified:true only where the figure was read from the cited official document (checked 29 Nov 2026).
// Unverified rules are never applied automatically; offered voltages are compared instead.
export const RULES_CHECKED = '2026-11-29';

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
    source: 'APERC Retail Supply Tariff Order FY2025-26 (20.02.2025), Chapter XI Part B clause 6.1(1); FY2026-27 text expected to repeat it but not checked',
    url: 'https://aperc.gov.in/page/Tariff_Orders',
    bands: [
      { maxKva: 1500, kv: 11, alternatives: [33], note: 'GTCS clause 3.2.2.1 (APCPDCL consolidation, 13.04.2018) also lists 33 kV up to 1,500 kVA' },
      { maxKva: 2500, kv: 11, alternatives: [33], note: '11 kV only if the DISCOM finds it technically feasible; otherwise 33 kV' },
      { maxKva: 5000, kv: 33, alternatives: [] },
    ],
  },
};

// HT industrial tariff. energy is ₹ per billing unit (kVAh here); demand ₹/kVA/month on billing demand
// (higher of recorded maximum demand and 80% of contracted demand). todAdjust is the flat-24-hour average
// of the time-of-day surcharges and rebates, ₹/kVAh.
export const HT_TARIFFS = {
  Telangana: {
    verified: true, category: 'HT-I(A) Industry (General)',
    order: 'TGERC Retail Supply Tariff Order FY2026-27, O.P. Nos. 79 & 80 of 2025, dated 30.03.2026, clauses 4.16.3–4.16.5 and 4.29',
    effective: '2026-04-01 to 2027-03-31',
    url: 'https://tgsouthernpower.org/resources/PDF/Tariffs/68tarifffile.pdf',
    byKv: {
      11: { energy: 7.65, unit: 'kVAh', demand: 500, todAdjust: (1.5 * 8 - 0.5 * 8) / 24, customerChargeMonth: 2000 },
      33: { energy: 7.15, unit: 'kVAh', demand: 500, todAdjust: (1.5 * 8 - 0.5 * 8) / 24, customerChargeMonth: 3500 },
    },
    excluded: 'FSA/FCA (up to ₹0.30/kWh without prior approval, Regulation 2 of 2023) and electricity duty are excluded. Duty is 6 paise/unit under the 1939 Act, read from a non-government copy.',
  },
  'Andhra Pradesh': {
    verified: false, category: 'HT-III(A) Industry (General)',
    order: 'APERC Retail Supply Tariff Order FY2026-27, dated 25.03.2026',
    effective: '2026-04-01 to 2027-03-31',
    url: 'https://aperc.gov.in/page/Tariff_Orders',
    demandVerified: 475,
    reference: 'FY2025-26 order (20.02.2025) energy, ₹/kVAh: 11 kV peak 7.80/7.30, normal 6.30, off-peak 5.55; 33 kV peak 7.35/6.85, normal 5.85, off-peak 5.10. The FY2026-27 official text confirms ₹475/kVA/month demand and the time-of-day hours; current energy rates are confirmed only by a secondary summary, so they are not applied.',
    byKv: {},
    excluded: 'FPPCA (uncapped from 01.04.2026) and electricity duty (₹1.00/kWh, G.O.Ms.No.7 of 08.04.2022; ICE Policy reimbursement possible) are excluded.',
  },
};

// Development charges (non-refundable, ₹/kVA of contracted demand) and initial security deposit (refundable).
export const DEVELOPMENT_CHARGES = {
  Telangana: { 11: 1200, 33: 1200, gstPct: 18, source: 'TGERC Regulation 4 of 2013 (TGSPDCL schedule)', url: 'https://tgsouthernpower.org/resources/PDF/Tarrif_Regulations/DevChargesandSecDep.pdf' },
  'Andhra Pradesh': { 11: 1800, 33: 1500, gstPct: 0, source: 'APERC Regulation 6 of 2021 (APCPDCL schedule)', url: 'https://apcpdcl.in/faqs.php' },
};
// ₹500/kVA per shift of contracted demand for HT industry in both states; three shifts assumed for a 24-hour plant (inference).
export const SECURITY_DEPOSIT = { perKvaPerShift: 500, shifts: 3, note: '₹500/kVA per shift (Regulation 6 of 2004 as amended); three shifts assumed for continuous operation' };

// Project planning allowances (lakh INR unless stated). Not DISCOM estimates; replace with a quotation.
export const CONNECTION_COSTS = {
  11: { overheadLakhKm: [10, 6, 20], undergroundLakhKm: [45, 30, 70], lineTapLakh: [3, 2, 6], substationBayLakh: [15, 8, 30], consumerFixedLakh: 10, consumerPerKvaLakh: 0.02, crossingLakh: 2, reinforcementLakh: [0, 0, 25], leadMonths: [6, 4, 9] },
  33: { overheadLakhKm: [18, 12, 35], undergroundLakhKm: [80, 55, 120], lineTapLakh: [6, 4, 12], substationBayLakh: [40, 25, 70], consumerFixedLakh: 25, consumerPerKvaLakh: 0.025, crossingLakh: 4, reinforcementLakh: [0, 0, 60], leadMonths: [10, 8, 15] },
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
