// One-at-a-time sensitivity on the margin and on unresolved score inputs. Deterministic bounds, not probabilities.
import { economics } from './engine.js';
import { SITE_WEIGHTS, tierOf } from './sitescore.js';
import { PRICE_SCHEMES } from './config/model-config.js';
const read = (o, p) => p.split('.').reduce((v, k) => v?.[k], o);
const write = (o, p, v) => { const ks = p.split('.'); let t = o; for (const k of ks.slice(0, -1)) t = t[k] ??= {}; t[ks.at(-1)] = v; };
const MARGIN_INPUTS = [
  ['priceMmbtu', 'CBG realised price', I => [I.priceMmbtu * 0.85, I.priceMmbtu * 1.1], 'Scheme/contract price unconfirmed; −15% / +10% scenario'],
  ['feedstockRates.napier.price', 'Napier farm-gate cost', null, 'Growing, lease, irrigation and margin allowances'],
  ['napierDelivered', 'Napier procurement volume cost', I => [0.8, 1.35], 'Catchment supply/yield uncertainty applied to annual Napier cost'],
  ['plantCapexCr', 'Plant EPC capital', null, 'No vendor quotation'],
  ['kwhPerKg', 'Process electricity', null, 'Component load model range'],
  ['tariff', 'Electricity tariff', null, 'Planning rate unless a verified schedule applies'],
  ['utilisationPct', 'Output utilisation', I => [Math.min(I.utilisationPct, 75), I.utilisationPct], 'Ramp-up, downtime and feed-quality risk'],
  ['napierYield', 'Napier yield', null, 'Irrigated yield range; acres and feedstock cost move with yield'],
  ['roadKm', 'Cascade road distance', null, 'Routed or allowance distance; buyer location unconfirmed'],
  ['pipelineKm', 'Pipeline route length', null, 'Listed lead × 1.15 route factor; no surveyed alignment'],
  ['interestPct', 'Interest / discount rate', I => [Math.max(0, I.interestPct - 2), I.interestPct + 2], '±2 percentage points'],
  ['labourLakhYr', 'Staffing cost', null, 'Planning allowance'],
  ['connectionKm', 'Power connection route', null, 'Straight-line × 1.35 until surveyed'],
];
export function sensitivity(A) {
  const E = A.estimate, base = A.economics.marginKg, I0 = A.inputs;
  if (base == null) return { base: null, rows: [], unresolved: [], note: 'Margin unavailable until the recipe is valid.' };
  const rows = [];
  for (const [path, label, bounds, basis] of MARGIN_INPUTS) {
    if (path === 'roadKm' && I0.deliveryMode !== 'cascade' && I0.deliveryMode !== 'interim') continue;
    if (path === 'pipelineKm' && I0.deliveryMode === 'cascade') continue;
    const rec = E.records[path], [lo, hi] = bounds ? bounds(I0) : rec ? [rec.low, rec.high] : [null, null];
    if (lo == null || hi == null || (lo === hi && path !== 'napierDelivered')) continue;
    const margin = v => {
      const I = structuredClone(I0);
      if (path === 'napierDelivered') { if (I.procurementSummary) I.procurementSummary.annualNapierCost *= v; }
      else write(I, path, v);
      return economics(I, { computeBreakEven: false }).marginKg;
    };
    const a = margin(lo), b = margin(hi), worst = Math.min(a, b), best = Math.max(a, b);
    rows.push({ path, label, basis, low: lo, high: hi, value: path === 'napierDelivered' ? 1 : read(I0, path), marginLow: worst, marginHigh: best, swing: best - worst, changesDecision: (base >= 0) !== (worst >= 0) || (base >= 0) !== (best >= 0) });
  }
  const sync = PRICE_SCHEMES.sync_gail;
  if (I0.priceScheme !== 'sync_gail') {
    const I = { ...structuredClone(I0), priceScheme: 'sync_gail', priceMmbtu: sync.inrPerMmbtu, energyMmbtuKg: sync.mmbtuPerKg };
    const m = economics(I, { computeBreakEven: false }).marginKg, gross = I0.priceMmbtu * I0.energyMmbtuKg;
    rows.push({ path: 'priceScheme', label: 'ACP not active (sync price)', basis: `${sync.label}: ₹${sync.inrPerMmbtu}/MMBtu × ${sync.mmbtuPerKg} MMBtu/kg, valid to ${sync.validTo}`, low: sync.inrPerMmbtu * sync.mmbtuPerKg, high: gross, value: gross,
      marginLow: Math.min(m, base), marginHigh: Math.max(m, base), swing: Math.abs(base - m), changesDecision: (base >= 0) !== (m >= 0) });
  }
  rows.sort((x, y) => y.swing - x.swing);
  // Model 8.3: always surface Napier yield even when it is not in the top swing set.
  const yieldIdx = rows.findIndex(r => r.path === 'napierYield');
  if (yieldIdx > 7) { const [y] = rows.splice(yieldIdx, 1); rows.splice(7, 0, y); }
  else if (yieldIdx < 0 && E.records?.napierYield) {
    const rec = E.records.napierYield, lo = rec.low, hi = rec.high;
    if (lo != null && hi != null && lo !== hi) {
      const margin = v => { const I = structuredClone(I0); write(I, 'napierYield', v); return economics(I, { computeBreakEven: false }).marginKg; };
      const a = margin(lo), b = margin(hi), worst = Math.min(a, b), best = Math.max(a, b);
      rows.push({ path: 'napierYield', label: 'Napier yield', basis: 'Irrigated yield range; acres and feedstock cost move with yield', low: lo, high: hi, value: I0.napierYield, marginLow: worst, marginHigh: best, swing: best - worst, changesDecision: (base >= 0) !== (worst >= 0) || (base >= 0) !== (best >= 0) });
    }
  }
  const S = A.score, W = S.weights || SITE_WEIGHTS, raw = Object.entries(S.parts).reduce((s, [k, p]) => s + W[k] * p.v, 0);
  const unresolved = Object.entries(S.parts).filter(([, p]) => (p.unresolvedWeight || 0) > 0).map(([k, p]) => {
    const lo = p.ulow ?? p.low, hi = p.uhigh ?? p.high, points = W[k] * (hi - lo);
    const lowScore = S.score == null ? null : Math.round(raw - W[k] * (p.v - lo));
    const highScore = S.score == null ? null : Math.round(raw + W[k] * (hi - p.v));
    return { part: k, points: Math.round(points), lowScore, highScore, changesDecision: S.score != null && tierOf(lowScore) !== tierOf(highScore) };
  }).sort((a, b) => b.points - a.points);
  return { base, rows: rows.slice(0, 8), unresolved, note: 'Each input is moved to its planning bound with all others held at base. Bounds are planning sensitivities, not probability intervals.' };
}
