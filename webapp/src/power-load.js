// Process electrical load, model load-1.0. Transparent engineering screening estimate, not an EPC load list.
// Compression is counted here once, sized to the selected delivery pressure; delivery costs add only
// an explicit off-site booster override (compressionKwhKg, default 0).
import LIBRARY from '../public/data/feedstock_library.json' with { type: 'json' };
export const LOAD_VERSION = 'load-1.0';
const FEEDS = Object.fromEntries(LIBRARY.feedstocks.map(f => [f.id, f]));
// kWh per tonne of fresh feed: [base, low, high]. Planning assumptions by feed handling type.
const PREP = { napier: [6, 3, 10], paddy_straw: [15, 8, 25], maize_stover: [15, 8, 25], cane_trash: [15, 8, 25], efb: [15, 8, 25], press_mud: [3, 1, 6], cattle_dung: [2, 1, 4], poultry_litter: [3, 1, 6], pome: [1, 0.5, 2], msw_organic: [10, 5, 18] };
const DIGESTION = { pome: [3, 2, 5] }, DIGESTION_DEFAULT = [7, 4, 10];
export const DELIVERY_PRESSURE_BAR = { cascade: [250, 200, 250], cgd: [26, 16, 49], trunk: [70, 45, 98] };
export const STANDARD_TRANSFORMERS_KVA = [100, 160, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000];
const CBG_NM3_PER_KG = 1.297, CBG_CH4_FRACTION = 0.95;

// Isothermal work for methane-rich gas from the upgrading outlet, divided by an overall machine efficiency.
export function compressionKwhKg(dischargeBar, { suctionBar = 7, efficiency = 0.65, tempK = 303 } = {}) {
  if (!(dischargeBar > suctionBar)) return 0;
  return 8.314 * tempK * Math.log(dischargeBar / suctionBar) / 0.01728 / efficiency / 3.6e6;
}
export const nextTransformerKva = kva => STANDARD_TRANSFORMERS_KVA.find(s => s >= kva) ?? Math.ceil(kva / 500) * 500;

function deliveryShares(I) {
  if (I.deliveryMode === 'interim') {
    const days = Math.max(1, I.days || 330), years = Math.max(1, I.years || 15);
    const f = Math.max(0, (I.interimDays || 0) / (days * years));
    return { cascade: f, [I.pipelineTarget === 'cgd' ? 'cgd' : 'trunk']: 1 - f };
  }
  return { [I.deliveryMode === 'cgd' ? 'cgd' : I.deliveryMode === 'trunk' ? 'trunk' : 'cascade']: 1 };
}

export function processLoad(I) {
  const kgDay = I.tpd * 1000, ch4 = Math.max(0.4, Math.min(0.75, (I.biogasCh4Pct || 55) / 100));
  const feeds = Object.entries(I.mix || {}).filter(([, s]) => s > 0).map(([id, share]) => {
    const f = FEEDS[id] || {}, ratio = id === 'napier' ? I.napierRatio : (f.t_per_tpd_cbg || 20);
    return { id, name: f.name || id, tDay: I.tpd * share / 100 * ratio, prep: PREP[id] || [8, 4, 15], digest: DIGESTION[id] || DIGESTION_DEFAULT };
  });
  const feedT = feeds.reduce((s, f) => s + f.tDay, 0);
  const sum = (k, i) => feeds.reduce((s, f) => s + f.tDay * f[k][i], 0);
  const rawNm3 = kgDay * CBG_NM3_PER_KG * CBG_CH4_FRACTION / ch4 / (1 - 0.01);
  const shares = deliveryShares(I);
  const comp = i => Object.entries(shares).reduce((s, [mode, w]) => s + w * compressionKwhKg(DELIVERY_PRESSURE_BAR[mode][i]), 0);
  const head = Math.max(10, (I.pinWaterLevelM || 20) + 20), waterKwhM3 = 0.002725 * head / 0.55;
  const waterM3 = I.tpd * I.waterPerTpd;
  const rows = [
    { id: 'feed', label: 'Feed preparation and handling', base: sum('prep', 0), low: sum('prep', 1), high: sum('prep', 2), basis: `${Math.round(feedT)} t/day fresh feed × recipe-specific kWh/t (Napier 6, straw/EFB 15, dung 2, POME 1)` },
    { id: 'digestion', label: 'Digestion auxiliaries', base: sum('digest', 0), low: sum('digest', 1), high: sum('digest', 2), basis: 'Mixers, recirculation/heating pumps and digestate transfer: 7 kWh/t fresh feed (4–10); liquid POME 3' },
    { id: 'upgrading', label: 'Biogas upgrading', base: rawNm3 * 0.22, low: rawNm3 * 0.16, high: rawNm3 * 0.30, basis: `${Math.round(rawNm3).toLocaleString('en-IN')} Nm³/day raw biogas at ${Math.round(ch4 * 100)}% CH₄ × 0.22 kWh/Nm³ (0.16–0.30, membrane/PSA/water-scrub order of magnitude incl. feed compressor)` },
    { id: 'compression', label: 'CBG compression to delivery pressure', base: kgDay * comp(0), low: kgDay * comp(1), high: kgDay * comp(2), basis: Object.entries(shares).map(([m, w]) => `${Math.round(w * 100)}% ${m} at ${DELIVERY_PRESSURE_BAR[m][0]} bar`).join(' + ') + ' from 7 bar; isothermal work ÷ 65% machine efficiency. Counted once; not repeated in delivery cost' },
    { id: 'water', label: 'Plant water pumping', base: waterM3 * waterKwhM3, low: waterM3 * waterKwhM3 * 0.7, high: waterM3 * waterKwhM3 * 1.5, basis: `${Math.round(waterM3)} m³/day × ${head.toFixed(0)} m head (water level + 20 m) at 55% pump efficiency; treatment/RO not included` },
  ];
  const process = k => rows.reduce((s, r) => s + r[k], 0);
  rows.push({ id: 'other', label: 'Other auxiliaries', base: process('base') * 0.08, low: process('low') * 0.05, high: process('high') * 0.12, basis: '8% of process load (5–12%): digestate dewatering, H₂S removal, chillers, flare blowers, lighting, controls, laboratory' });
  const modelled = process('base');
  const scale = I.manualOverrides?.kwhPerKg && I.kwhPerKg > 0 ? I.kwhPerKg * kgDay / modelled : 1;
  const components = rows.map(r => ({ ...r, kwhDay: r.base * scale, kwhKg: r.base * scale / kgDay }));
  const kwhDay = modelled * scale, lf = I.loadFactor || 0.7, pf = I.powerFactor || 0.9;
  const averageKw = kwhDay / 24, peakKw = averageKw / lf, kva = peakKw / pf;
  return {
    version: LOAD_VERSION, components, kwhDay, kwhKg: kwhDay / kgDay, modelledKwhKg: modelled / kgDay,
    lowKwhKg: rows.reduce((s, r) => s + r.low, 0) / kgDay, highKwhKg: rows.reduce((s, r) => s + r.high, 0) / kgDay,
    averageKw, peakKw, kva, transformerKva: nextTransformerKva(kva), loadFactor: lf, powerFactor: pf, rawBiogasNm3Day: rawNm3, feedTDay: feedT,
    deliveryShares: shares, scaledToOverride: scale !== 1,
    assumptions: ['Indicative peak = average kW ÷ load factor; kVA = peak kW ÷ power factor.', 'Load factor and power factor are planning assumptions until the EPC load list and duty cycles are available.', 'Compression is sized from the upgrading outlet to the delivery pressure for the selected route; pipeline pressures need operator confirmation.'],
  };
}
