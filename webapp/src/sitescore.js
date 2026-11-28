// Site score (0–100): one number from four parts, then hard caps for siting rules.
//   offtake   gas-offtake score (GAIL / CGS / CNG / GA intake)                       35%
//   feedstock Napier land within 25 km (land, competing crops, lease rate)            + residue coverage   30%
//   water     nearest CGWB groundwater depth, rainfall, groundwater category          20%
//   power     nearest substation or ≥33 kV line (OpenStreetMap + researched)          15%
// A part with no data is left out and the other weights re-normalise. Caps apply after weighting.
// AI-researched inputs (score_inputs from /api/research) are judgements and are labelled as such.
export const SITE_WEIGHTS = { offtake: 35, feedstock: 30, water: 20, power: 15 };
export const RESIDUE_FULL = 0.5; // residue covering half the annual press-mud need scores full marks

// lin(x, good, bad): 1 at `good`, 0 at `bad`, linear in between, clamped.
const lin = (x, good, bad) => Math.max(0, Math.min(1, (bad - x) / (bad - good)));
const CATEGORY_WATER = { safe: 1, 'semi-critical': 0.8, critical: 0.5, 'over-exploited': 0.2, saline: 0.4 };
const COMPETITION = { low: 1, medium: 0.85, high: 0.7 };
/** "Madhira mandal" or "NTR district (all 20 units safe)" for the category object from /api/groundwater. */
export const catWhere = c => (c.from_district ? `${c.district} district (all ${c.district_summary?.units ?? ''} units ${String(c.category).toLowerCase()})` : `${c.unit} mandal`);
export const normCategory = c => { const k = String(c || '').toLowerCase().trim().replace(/\s+/g, '-'); return CATEGORY_WATER[k] != null ? k : null; };

/**
 * Best groundwater station from /api/groundwater: a fresh reading a little further away beats a stale one next door
 * (15 days of age count like 1 km). Skips stations whose readings failed the clean-up.
 */
export function nearestGW(gw, maxKm = 50) {
  const ok = (gw?.stations || []).filter(s => s.latest && !s.qc && s.d <= maxKm && (s.age_days ?? 0) <= 240);
  return ok.sort((a, b) => (a.d + (a.age_days ?? 0) / 15) - (b.d + (b.age_days ?? 0) / 15))[0] || null;
}

/**
 * Depth used for scoring: the dry-season (deepest) level when the station has months of readings; for a fresh
 * single reading, today's level plus the typical seasonal swing at nearby wells (dry_est, from the API); else the latest.
 */
export const dryDepth = s => (s.deepest && (s.monthly?.length ?? 0) >= 6 ? Math.max(s.latest.depth, s.deepest.depth) : s.dry_est ?? s.latest.depth);

/** Parses the AI's score_inputs block; anything malformed becomes "not found". */
export function cleanAI(si) {
  if (!si || typeof si !== 'object') return null;
  const cat = normCategory(si.groundwater_category);
  const comp = String(si.competing_cash_crops || '').toLowerCase().trim();
  const lease = Number(String(si.lease_rate_inr_per_acre_yr ?? '').replace(/[,₹\s]/g, ''));
  return {
    groundwater_category: cat,
    competing_cash_crops: COMPETITION[comp] != null ? comp : null,
    lease_rate_inr_per_acre_yr: Number.isFinite(lease) && lease > 0 ? lease : null,
    source: /^https?:\/\//.test(si.source || '') ? si.source : '',
  };
}

/**
 * Inputs (all optional except analysis/tpd):
 *  analysis      result of analyse(pt): score, ga.residual_tpd
 *  tpd           plant size
 *  needAcres     Napier acres needed
 *  napierAble25  Napier-able acres within 25 km (estimate from land cover and conversion rates)
 *  cropAcres25   cropland within 25 km
 *  gw            best groundwater station (nearestGW)
 *  gwCat         CGWB mandal category from /api/groundwater (official; overrides the AI's)
 *  waterM3Day    plant process water
 *  rainMm        mean annual rainfall
 *  villageKm     nearest mapped settlement (OpenStreetMap)
 *  builtAcres1500 built-up land within 1.5 km (satellite)
 *  substationKm, hvLineKm  nearest mapped (OpenStreetMap and researched)
 *  residue       { coverage, tonnesYr, needYr, sources[] } from registered sugar mills within 50 km
 *  ai            cleanAI() result or null
 */
export function siteScore(I) {
  const parts = {}, caps = [], gates = [];
  const ai = I.ai || null;
  const gaRes = I.analysis?.ga?.residual_tpd;

  // 1. Gas offtake
  if (I.analysis?.score != null) parts.offtake = { v: I.analysis.score / 100, short: 'GAIL, CGS and CNG nearness', note: 'nearness to GAIL tap-offs, CNG stations and city gate stations' };

  // 2. Feedstock: Napier land, adjusted for competing crops and lease cost; plus residue coverage
  if (I.napierAble25 != null && I.needAcres > 0) {
    const ratio = I.napierAble25 / I.needAcres;
    const comp = COMPETITION[ai?.competing_cash_crops] ?? 0.9;
    const lease = ai?.lease_rate_inr_per_acre_yr ? 0.5 + 0.5 * lin(ai.lease_rate_inr_per_acre_yr, 15000, 50000) : 0.9;
    const landV = lin(ratio, 3, 1) * comp * lease;
    const notes = [`${Math.round(I.napierAble25).toLocaleString('en-IN')} Napier-able acres vs ${Math.round(I.needAcres).toLocaleString('en-IN')} needed (${ratio.toFixed(1)}×)`,
      ai?.competing_cash_crops ? `cash-crop competition ${ai.competing_cash_crops} (AI)` : 'cash-crop competition not researched',
      ai?.lease_rate_inr_per_acre_yr ? `lease ₹${Math.round(ai.lease_rate_inr_per_acre_yr).toLocaleString('en-IN')}/acre/yr (AI)` : 'lease rate not found'];
    if (I.residue?.sources?.length) {
      const resV = Math.min(1, I.residue.coverage / RESIDUE_FULL);
      parts.feedstock = { v: 0.7 * landV + 0.3 * resV, short: `land ${ratio.toFixed(1)}× need, press mud ${Math.round(I.residue.coverage * 100)}%`, note: `${notes.join('; ')}; press mud from registered sugar mills covers ${Math.round(I.residue.coverage * 100)}% of need` };
    } else parts.feedstock = { v: landV, short: `land ${ratio.toFixed(1)}× need within 25 km`, note: notes.join('; ') };
  }

  // 3. Water: dry-season groundwater depth blended with rainfall, scaled by the mandal's groundwater category
  const gw = I.gw || null;
  if (gw || I.rainMm) {
    const dd = gw ? dryDepth(gw) : null;
    const g = gw ? lin(dd, 5, 30) : null;
    const r = I.rainMm ? lin(I.rainMm, 1000, 500) : null;
    const base = g != null && r != null ? 0.75 * g + 0.25 * r : g ?? r;
    const official = normCategory(I.gwCat?.category);
    const cat = official || ai?.groundwater_category;
    const catTxt = official ? `${catWhere(I.gwCat)}: ${official} (CGWB ${I.gwCat.year}, ${I.gwCat.stage_pct}% extracted)` : cat ? `category ${cat} (AI)` : 'category not found';
    const f = CATEGORY_WATER[cat] ?? 0.85;
    const depthTxt = gw ? (dd > gw.latest.depth + 0.5 ? `${gw.latest.depth.toFixed(1)} m now, ${dd.toFixed(1)} m dry season${gw.deepest ? '' : ' (est.)'}` : `${gw.latest.depth.toFixed(1)} m deep`) : null;
    const catShort = cat ? cat.replace(/^./, c => c.toUpperCase()) : 'category ?';
    parts.water = { v: base * f, short: gw ? `${dd.toFixed(1)} m ${dd > gw.latest.depth + 0.5 ? 'dry season' : 'deep'} · ${catShort}` : `rain ${Math.round(I.rainMm)} mm/yr · ${catShort}`,
      note: [gw && `groundwater ${depthTxt} at ${gw.name}, ${gw.d.toFixed(1)} km`, I.rainMm && `rain ${Math.round(I.rainMm)} mm/yr`, catTxt].filter(Boolean).join(', ') };
    if (gw && dd > 30) caps.push({ cap: 50, text: `Groundwater ${dd.toFixed(1)} m deep in the dry season: borewell yield risk` });
    if (cat === 'over-exploited') caps.push({ cap: 50, text: `Groundwater over-exploited${official ? ` (CGWB ${I.gwCat.year})` : ''}: new industrial borewells are restricted` });
    if (cat === 'saline') caps.push({ cap: 50, text: 'Groundwater saline: plan for treated or surface water' });
  }

  // 4. Power
  if (I.substationKm != null || I.hvLineKm != null) {
    const c = [I.substationKm != null && { v: lin(I.substationKm, 2, 15), why: `substation ${I.substationKm.toFixed(1)} km` }, I.hvLineKm != null && { v: 0.8 * lin(I.hvLineKm, 1, 10), why: `≥33 kV line ${I.hvLineKm.toFixed(1)} km` }].filter(Boolean);
    const best = c.sort((a, b) => b.v - a.v)[0];
    parts.power = { v: best.v, short: best.why, note: `${best.why} (OpenStreetMap and researched)` };
  }

  // Gates from the siting rules and GA intake
  if (I.villageKm != null) {
    const ok = I.villageKm >= 1.5;
    gates.push({ ok, text: `Nearest settlement ${I.villageKm.toFixed(2)} km (rule: at least 1.5 km)` });
    if (!ok) caps.push({ cap: 40, text: `Within 1.5 km of a village` });
  }
  if (gaRes != null) {
    const ok = gaRes >= I.tpd;
    gates.push({ ok, text: `GA residual intake ${gaRes} TPD for a ${I.tpd} TPD plant` });
    // Graded: the cap rises with the share of the plant's gas the GA can take (36% → 52, 93% → 86).
    if (!ok) {
      const share = Math.max(0, gaRes / I.tpd);
      caps.push({ cap: Math.round(30 + 60 * share), text: `GA residual ${gaRes} TPD covers ${Math.round(share * 100)}% of the ${I.tpd} TPD plant: the rest needs a GAIL injection, cascade sales or a smaller plant` });
    }
  }
  if (I.builtAcres1500 > 40) gates.push({ ok: null, warn: true, text: `${Math.round(I.builtAcres1500)} acres built-up within 1.5 km (satellite)` });

  let sw = 0, sv = 0;
  for (const [k, p] of Object.entries(parts)) { sw += SITE_WEIGHTS[k]; sv += SITE_WEIGHTS[k] * p.v; }
  const raw = sw ? Math.round((100 * sv) / sw) : null;
  const cap = caps.length ? Math.min(...caps.map(c => c.cap)) : 100;
  return {
    score: raw == null ? null : Math.min(raw, cap), raw, parts, gates, caps,
    have: Object.keys(parts).length, of: Object.keys(SITE_WEIGHTS).length, ai: !!ai,
  };
}

/**
 * Turns a siteScore() result into a decision view: verdict, confidence, blockers and what to verify.
 * I is the same input object passed to siteScore; extra: { acres, kva } for the checklist.
 */
export function decide(S, I, extra = {}) {
  // Only caps below the raw score change the verdict; a looser cap is a caution, not a blocker.
  const caps = S.caps.filter(c => S.raw == null || c.cap < S.raw), cap = caps.length ? Math.min(...caps.map(c => c.cap)) : null;
  let tone, title, summary;
  if (S.score == null) { tone = 'grey'; title = 'Analysing…'; summary = 'Reading land, water and power data.'; }
  else if (cap != null && cap <= 40) { tone = 'red'; title = 'Move the site'; summary = 'A siting rule fails at this exact spot. A nearby point may pass.'; }
  else if (cap != null) { tone = 'amber'; title = 'Blocker to resolve first'; summary = 'Good in parts, but a hard constraint limits the plant until it is solved.'; }
  else if (S.score >= 70) { tone = 'green'; title = 'Strong candidate'; summary = 'Worth detailed due diligence: confirm the checks below.'; }
  else if (S.score >= 55) { tone = 'lime'; title = 'Promising, verify'; summary = 'Viable on screening data; the weaker parts need confirming.'; }
  else if (S.score >= 40) { tone = 'amber'; title = 'Marginal'; summary = 'Several parts are weak. Compare with other sites first.'; }
  else { tone = 'red'; title = 'Not recommended'; summary = 'Weak on most parts at screening level.'; }

  // confidence: how much of the score rests on measured, nearby, recent data
  const gaps = [];
  if (S.have < S.of) gaps.push('some data still loading');
  if (!I.gw) gaps.push('no groundwater station with a usable reading within 50 km');
  else {
    if (I.gw.d > 10) gaps.push(`best groundwater station is ${I.gw.d.toFixed(0)} km away`);
    const age = I.gw.age_days ?? (Date.now() - new Date(I.gw.latest.t)) / 864e5;
    if (age > 120) gaps.push(`groundwater reading is ${Math.round(age)} days old`);
  }
  const officialCat = normCategory(I.gwCat?.category);
  if (!officialCat && !I.ai?.groundwater_category) gaps.push('mandal groundwater category not found');
  if (!I.ai) gaps.push('AI research not run (crops, lease rate)');
  else if (!I.ai.lease_rate_inr_per_acre_yr) gaps.push('local lease rate not found');
  if (I.analysis?.ga?.how && /inferred/.test(I.analysis.ga.how)) gaps.push('GA inferred from nearby stations');
  const confidence = gaps.length <= 1 ? 'High' : gaps.length <= 3 ? 'Medium' : 'Low';

  const parts = Object.entries(S.parts);
  const strengths = parts.filter(([, p]) => p.v >= 0.75).map(([k]) => k);
  const weak = parts.filter(([, p]) => p.v < 0.5).map(([k]) => k);

  const gaRes = I.analysis?.ga?.residual_tpd;
  const verify = [
    { k: 'offtake', bad: gaRes != null && gaRes < I.tpd, text: gaRes != null && gaRes < I.tpd
      ? `Offtake: GA has ${gaRes} TPD residual intake for a ${I.tpd} TPD plant. Get written capacity from the CGD (or GAIL injection) before anything else.`
      : 'Offtake: get a letter of intent from the CGD or GAIL for the full TPD and the injection point.' },
    { k: 'feedstock', bad: weak.includes('feedstock'), text: `Napier land: secure about ${Math.round((extra.acres || 0) * 1.5).toLocaleString('en-IN')} acres under lease or contract (1.5× the ${Math.round(extra.acres || 0).toLocaleString('en-IN')} acre need). Check titles on Bhu Bharati (TG) or Meebhoomi (AP).` },
    { k: 'water', bad: weak.includes('water') || !officialCat || officialCat !== 'safe', text: officialCat
      ? `Water: ${catWhere(I.gwCat)} is ${officialCat} (CGWB ${I.gwCat.year}, ${I.gwCat.stage_pct}% of groundwater extracted). Drill a test borewell and run a 24-hour yield test for about ${Math.round(I.waterM3Day || 0)} m³/day; apply for the groundwater no-objection certificate (CGWA, or the state authority under WALTA)${officialCat === 'safe' ? '' : ', which is restricted in this category'}.`
      : 'Water: drill a test borewell and run a yield test; confirm the mandal groundwater category with the state Ground Water Department.' },
    { k: 'power', bad: weak.includes('power'), text: `Power: apply to the DISCOM for a feasibility report for about ${Math.round(extra.kva || 0).toLocaleString('en-IN')} kVA HT supply.` },
    { k: 'site', bad: I.villageKm != null && I.villageKm < 1.5, text: 'Site: walk the 1.5 km radius; mapped village centres miss outlying houses.' },
  ];
  return { tone, title, summary, cap, confidence, gaps, strengths, weak, verify };
}
