/**
 * UI 9.2 score ledger: enrich each score factor with measured/rule/earned/lost/source/status
 * and dataConfidence. Pure post-processing — does not change siteScore math.
 * (No import from sitescore.js — attachScoreLedger is called from there.)
 *
 * Measured = raw observation with unit (ledger Measured column).
 * Scaled value (0–1 → score/100) appears only in the tap-open formula/working.
 * Status is from the factor's own source, not the part's aggregate status.
 * dataConfidence = share of points EARNED (not of 100 available).
 */

const fin = Number.isFinite;
const PART_NAMES = {
  economics: 'Running cost',
  offtake: 'Gas offtake',
  feedstock: 'Feedstock & land',
  water: 'Plant water',
  power: 'Power access',
};
const DEFAULT_WEIGHTS = { economics: 30, offtake: 25, feedstock: 25, water: 12, power: 8 };

/** Cost-line evidence that would lower each ₹/kg driver. */
const COST_EVIDENCE = {
  feedstock: 'farm-gate / mill quote',
  capital: 'EPC quote',
  power: 'DISCOM power letter',
  delivery: 'GAIL delivery quote',
  labour: 'contractor wage quote',
  maintenance: 'O&M quote',
  water: 'bore / surface water tariff',
  other: 'site works quote',
  procurementFinance: 'working-capital quote',
};

/** Map engine status / step → Confirmed | Confirmed (policy) | Mapped | Estimate. */
export function factorStatus(raw, { evidence = false, partStatus = null } = {}) {
  if (evidence) return 'Confirmed';
  const s = String(raw || partStatus || '').toLowerCase().trim();
  if (s === 'confirmed (policy)' || s === 'confirmed_policy' || s === 'policy') return 'Confirmed (policy)';
  if (s === 'confirmed' || s === 'user confirmed' || s === 'user-confirmed') return 'Confirmed';
  if (s === 'mapped' || s === 'live' || s === 'snapshot') return 'Mapped';
  return 'Estimate';
}

/** Points that count toward dataConfidence.confirmed (policy counts as Confirmed). */
export function isConfirmedStatus(status) {
  return status === 'Confirmed' || status === 'Confirmed (policy)';
}

function round1(x) {
  return fin(x) ? Math.round(x * 10) / 10 : null;
}

function round2(x) {
  return fin(x) ? Math.round(x * 100) / 100 : null;
}

function pct1(x) {
  return fin(x) ? round1(x * 100) : null;
}

function rs(x) {
  return fin(x) ? `₹${round2(x)}` : '—';
}

/** Official map / GIS → Mapped; model prior / default / unverified → Estimate; on-file proof → Confirmed. */
function resolveFactorStatus(f, partId, I = {}, evidenceByPart = {}) {
  const factorId = `${partId}:${f.label}`;
  // Checks & evidence: per-factor proof overrides any prior status.
  if (Array.isArray(I.confirmedFactorIds) && I.confirmedFactorIds.includes(factorId)) return 'Confirmed';
  const proof = I.evidenceFactorProofs?.[factorId];
  if (proof && (proof.proofId || proof.status === 'Confirmed')) return 'Confirmed';

  if (f.status && ['Confirmed', 'Confirmed (policy)', 'Mapped', 'Estimate'].includes(f.status)) return f.status;
  const label = String(f.label || '');
  const step = String(f.step || '').toLowerCase();
  const X = I.estimates || {};
  const G = X.napierGrid?.scoreInputs || {};
  const gridOn = G.gridLoaded === true;

  // Confirmed: evidence on file for that part.
  if (evidenceByPart[partId] && (partId === 'offtake' || partId === 'water' || partId === 'feedstock' || partId === 'power')) {
    // Only elevate when the factor itself is user-backed, not every sibling.
    if (partId === 'power' && I.powerConfirmed) return 'Confirmed';
    if (partId === 'offtake' && I.evidence?.offtake && /offtake certainty/i.test(label)) return 'Confirmed';
    if (partId === 'water' && I.evidence?.water && /need vs source|extraction/i.test(label)) return 'Confirmed';
    if (partId === 'feedstock' && I.evidence?.feedstock && /sign-up/i.test(label)) return 'Confirmed';
  }

  // Explicit step from factor builders.
  if (step === 'live' || step === 'mapped' || step === 'snapshot') return 'Mapped';
  if (step === 'confirmed_policy' || step === 'confirmed (policy)') return 'Confirmed (policy)';
  if (step === 'confirmed') return 'Confirmed';
  if (step === 'estimate' || step === 'modelled' || step === 'unavailable') return 'Estimate';

  // Per-factor source rules (UI 9.2 / 9.3).
  if (/net all-in/i.test(label)) return 'Estimate'; // cost model
  // Pipeline offtake certainty rides published GOBARdhan / GAIL synchro policy; cascade share stays Estimate.
  if (/offtake certainty/i.test(label)) {
    const pipeKg = I.routeCost?.kgDayPipeline;
    const casKg = I.routeCost?.kgDayCascade;
    const day = (fin(pipeKg) ? pipeKg : 0) + (fin(casKg) ? casKg : 0);
    if (day > 0 && (fin(casKg) ? casKg : 0) / day < 0.05) return 'Confirmed (policy)';
    if (day > 0 && (fin(pipeKg) ? pipeKg : 0) / day >= 0.95) return 'Confirmed (policy)';
    return 'Estimate'; // mixed or cascade-heavy until uptake letters
  }
  if (/farmer economics/i.test(label)) {
    return X.farmerEconomics?.unverified === false ? 'Mapped' : 'Estimate'; // CACP prior when unverified
  }
  if (/sign-up share/i.test(label)) return gridOn || step === 'live' ? 'Mapped' : 'Estimate'; // napier grid
  if (/average haul/i.test(label)) return fin(G.averageHaulKm) ? 'Mapped' : 'Estimate'; // napier grid
  if (/zone water/i.test(label)) return fin(G.waterAssured) ? 'Mapped' : 'Estimate'; // napier grid cells
  if (/competition/i.test(label)) {
    const registry = X.competition?.registryLoaded === true
      || Array.isArray(I.analysis?.cascadePlants)
      || Array.isArray(I.analysis?.plants75);
    return (fin(G.competitionShare) || registry) ? 'Mapped' : 'Estimate'; // plant registry / grid
  }
  if (/liquid manure/i.test(label)) {
    return X.lfom && fin(X.lfom.share25) ? 'Mapped' : 'Estimate'; // WorldCover cultivated
  }
  if (/extraction category/i.test(label)) {
    const cat = I.gwCat || X.groundwater?.categoryMeta || {};
    const listed = cat.listed === true || cat.match === 'exact' || cat.match === 'listed';
    return listed ? 'Mapped' : 'Estimate'; // CGWB list match vs default Safe
  }
  if (/need vs source/i.test(label)) return 'Estimate'; // model prior
  if (/road km to|voltage/i.test(label)) {
    return X.power?.status === 'mapped' || fin(X.power?.lead?.d) ? 'Mapped' : 'Estimate'; // OSM / APIIC
  }

  return factorStatus(f.step || f.status, { evidence: false });
}

/**
 * Resolve MEASURED value + unit (not the scaled 0–1 score).
 * Prefers explicit factor.measured; otherwise pulls from I / estimates.
 */
function resolveMeasured(f, partId, I = {}) {
  if (f.measured != null && f.measured !== '' && (typeof f.measured === 'string' || fin(f.measured))) {
    return {
      measured: f.measured,
      unit: f.unit || null,
      measuredText: f.measuredText || null,
    };
  }

  const label = String(f.label || '');
  const X = I.estimates || {};
  const G = X.napierGrid?.scoreInputs || {};
  const L = X.lfom;
  const O = I.routePlan?.offtake;
  const basis = String(f.basis || '');

  if (/net all-in/i.test(label)) {
    // Scoring all-in is the chosen-route net (basis text / _allIn), not full economics.costKg.
    const fromBasis = basis.match(/net all-in\s*₹\s*([\d,.]+)\s*\/\s*kg/i)
      || basis.match(/₹\s*([\d,.]+)\s*\/\s*kg/i);
    const allIn = fin(f._allIn) ? f._allIn
      : (fromBasis ? Number(fromBasis[1].replace(/,/g, '')) : null);
    if (fin(allIn)) return { measured: round2(allIn), unit: '₹/kg', measuredText: null };
  }

  if (/offtake certainty/i.test(label)) {
    const certainty = fin(O?.certainty) ? O.certainty : (fin(f.value) ? f.value : null);
    if (!fin(certainty)) return { measured: null, unit: null, measuredText: null };
    const pipe = fin(O?.pipeShare) ? O.pipeShare : null;
    const cas = fin(O?.cascadeShare) ? O.cascadeShare : null;
    let measuredText = null;
    if (fin(pipe) && fin(cas)) {
      measuredText = `${round2(certainty)} (pipe ${Math.round(pipe * 100)}% × 1.0 + cascade ${Math.round(cas * 100)}% × 0.8)`;
    }
    return { measured: round2(certainty), unit: null, measuredText };
  }

  if (/sign-up share/i.test(label)) {
    const share = fin(G.signUpShare10) ? G.signUpShare10 : (fin(G.signUpShare) ? G.signUpShare : null);
    if (fin(share)) {
      return { measured: round1(share * 100), unit: '%', measuredText: `${round1(share * 100)}% (contract acres / suitable acres, 10 km)` };
    }
  }

  if (/farmer economics/i.test(label)) {
    const ratio = X.farmerEconomics?.zoneRatio;
    if (fin(ratio)) return { measured: round2(ratio), unit: '×', measuredText: null };
  }

  if (/average haul/i.test(label)) {
    const km = fin(G.averageHaulKm) ? G.averageHaulKm : null;
    if (fin(km)) return { measured: round1(km), unit: 'km', measuredText: null };
    const m = basis.match(/([\d.]+)\s*km/i);
    if (m) return { measured: Number(m[1]), unit: 'km', measuredText: null };
  }

  if (/zone water/i.test(label)) {
    const w = fin(G.waterAssured) ? G.waterAssured : null;
    if (fin(w)) return { measured: pct1(w), unit: '%', measuredText: null };
  }

  if (/competition/i.test(label)) {
    const c = fin(G.competitionShare) ? G.competitionShare : null;
    if (fin(c)) return { measured: pct1(c), unit: '%', measuredText: null };
    const m = basis.match(/([\d.]+)\s*%/);
    if (m) return { measured: Number(m[1]), unit: '%', measuredText: null };
  }

  if (/liquid manure/i.test(label)) {
    const share = fin(L?.share25) ? L.share25 : null;
    const acres = fin(L?.landNeededAcres) ? L.landNeededAcres : null;
    if (fin(share)) {
      const pct = Math.round(share * 100);
      const acresTxt = fin(acres) ? ` · ${Math.round(acres).toLocaleString('en-IN')} acres` : '';
      return { measured: pct, unit: '%', measuredText: `${pct}%${acresTxt}` };
    }
  }

  if (/extraction category/i.test(label)) {
    const cat = I.gwCat || X.groundwater?.categoryMeta || X.groundwater?.categoryDetail || {};
    const listed = cat.listed === true || cat.match === 'exact' || cat.match === 'listed';
    const raw = cat.category || X.groundwater?.category || null;
    const title = raw ? String(raw).replace(/\b\w/g, c => c.toUpperCase()) : null;
    if (!listed && (title || cat.match === 'default' || cat.listed === false)) {
      const safe = title || 'Safe';
      return {
        measured: `${safe} (default - mandal not listed)`,
        unit: null,
        measuredText: `${safe} (default - mandal not listed)`,
      };
    }
    if (cat.displayCategory) {
      return { measured: String(cat.displayCategory), unit: null, measuredText: String(cat.displayCategory) };
    }
    if (title) return { measured: title, unit: null, measuredText: title };
  }

  if (/need vs source/i.test(label)) {
    const m = basis.match(/~\s*([\d.]+)\s*m³/);
    if (m) return { measured: Number(m[1]), unit: 'm³/day', measuredText: null };
  }

  if (/road km to/i.test(label)) {
    const d = X.power?.lead?.d ?? X.power?.routeKm ?? I.connectionKm;
    if (fin(d)) return { measured: round1(d), unit: 'km', measuredText: null };
  }

  if (/voltage/i.test(label)) {
    const kv = X.power?.lead?.voltageKv ?? X.power?.option?.kv;
    if (fin(kv)) return { measured: kv, unit: 'kV', measuredText: null };
  }

  // Last-resort parse from basis (never use scaled value × 100 as "measured").
  const money = basis.match(/₹\s*([\d,.]+)\s*\/\s*kg/i);
  if (money) return { measured: Number(money[1].replace(/,/g, '')), unit: '₹/kg', measuredText: null };
  const ratio = basis.match(/=\s*([\d.]+)\s*×/);
  if (ratio) return { measured: Number(ratio[1]), unit: '×', measuredText: null };
  return { measured: null, unit: null, measuredText: null };
}

function inferRule(factor) {
  if (factor.rule) return factor.rule;
  const b = String(factor.basis || '');
  const arrow = b.match(/\(([^)]*→[^)]*)\)/);
  if (arrow) return arrow[1].replace(/\s+/g, ' ').trim();
  const scale = b.match(/(\d[\d.%]*\s*→\s*\d[\d.%]*[^.]*)/);
  if (scale) return scale[1].trim();
  return b.split('.')[0]?.slice(0, 140) || 'Scored from model inputs';
}

function inferSource(factor, partId, status) {
  if (factor.sourceName || factor.source) {
    return {
      sourceName: factor.sourceName || factor.source,
      sourceDate: factor.sourceDate || factor.date || null,
    };
  }
  const byFactor = {
    'Net all-in ₹/kg': 'Route cost model (estimate)',
    'Offtake certainty': 'GAIL / GOBARdhan offtake terms (estimate)',
    'Sign-up share': 'Napier H3 grid (mapped)',
    'Farmer economics': 'CACP crop prior (estimate)',
    'Average haul road km': 'Napier H3 grid haul (mapped)',
    'Zone water assurance': 'Napier H3 grid water factor (mapped)',
    'Competition overlap': 'GOBARdhan plant registry (mapped)',
    'Liquid manure land': 'WorldCover cultivated acres (mapped)',
    'Extraction category': status === 'Mapped' ? 'CGWB GWRA list match (mapped)' : 'CGWB default Safe — mandal not listed (estimate)',
    'Need vs source': 'Plant water balance model (estimate)',
    'Road km to ≥33 kV': 'Mapped DISCOM / APIIC substations',
    'Voltage ≥33 kV': 'Mapped DISCOM / APIIC substations',
  };
  if (byFactor[factor.label]) {
    return { sourceName: byFactor[factor.label], sourceDate: partId === 'water' ? 'GWRA-2025' : null };
  }
  const defaults = {
    economics: { sourceName: 'Route economics model', sourceDate: null },
    offtake: { sourceName: 'GAIL / GOBARdhan offtake model', sourceDate: null },
    feedstock: { sourceName: 'Feedstock screening model', sourceDate: null },
    water: { sourceName: 'CGWB / state GW assessment', sourceDate: 'GWRA-2025' },
    power: { sourceName: 'Mapped DISCOM substations', sourceDate: null },
  };
  return defaults[partId] || { sourceName: PART_NAMES[partId] || partId, sourceDate: null };
}

/** Two largest positive cost lines with ₹/kg and the evidence that would lower them. */
function topCostDrivers(I = {}) {
  const costs = I.economics?.costs || I.basisEconomics?.costs || {};
  const skip = new Set(['creditAllowance', 'digestateDisposal', 'delivery']); // delivery often negative credit
  const rows = Object.entries(costs)
    .filter(([k, v]) => fin(v) && v > 0.05 && !skip.has(k))
    .map(([k, v]) => ({ key: k, kg: round2(v), evidence: COST_EVIDENCE[k] || 'quote on file' }))
    .sort((a, b) => b.kg - a.kg);
  // Prefer naming capital + power when both are material (EPC quote, power letter).
  const prefer = ['capital', 'power'];
  const preferred = prefer.map(k => rows.find(r => r.key === k)).filter(Boolean);
  const picks = preferred.length >= 2
    ? preferred.slice(0, 2)
    : rows.slice(0, 2);
  return picks;
}

function cascadeStationCount(I = {}) {
  const label = I.routePlan?.chosen?.label || I.routePlan?.chosen?.option || '';
  const m = String(label).match(/(\d+)\s*nearest/i) || String(I.routePlan?.chosen?.note || '').match(/(\d+)\s*nearest/i);
  if (m) return Number(m[1]);
  const basis = I.score?.parts?.economics?.factors?.[0]?.basis || '';
  const m2 = String(basis).match(/cascade\s*\((\d+)/i);
  if (m2) return Number(m2[1]);
  const n = I.estimates?.inputs?.cascadePlan?.stations?.length
    ?? I.analysis?.cascadeStations?.length
    ?? null;
  return fin(n) && n > 0 ? n : 9;
}

/** Plain-language win-back naming the specific drivers. */
export function winBackText(factor, partId, I = {}) {
  if (factor.winBack) return factor.winBack;
  if (!(fin(factor.lost) && factor.lost > 0.05)) return 'Already at full points for this factor.';

  if (partId === 'economics' || /net all-in/i.test(factor.label || '')) {
    const top = topCostDrivers(I);
    if (top.length >= 2) {
      return `Largest cost lines: ${top[0].key} ${rs(top[0].kg)}/kg (${top[0].evidence}) and ${top[1].key} ${rs(top[1].kg)}/kg (${top[1].evidence}).`;
    }
    if (top.length === 1) {
      return `Largest cost line: ${top[0].key} ${rs(top[0].kg)}/kg — file a ${top[0].evidence}.`;
    }
    return 'Lower net all-in ₹/kg (EPC quote, power letter, farm-gate quote).';
  }

  if (partId === 'offtake' || /offtake certainty/i.test(factor.label || '')) {
    const n = cascadeStationCount(I);
    return `Uptake letters from the ${n} cascade stations.`;
  }

  if (partId === 'water' || /extraction category|need vs source/i.test(factor.label || '')) {
    return 'Dry-season bore test.';
  }

  if (partId === 'power') {
    return 'DISCOM feasibility letter for a nearer ≥33 kV bay, or shorten the line route.';
  }

  if (partId === 'feedstock') {
    if (/liquid manure/i.test(factor.label || '')) {
      return 'Confirm LFOM offtake acres (farmer letters) or cut surplus digestate.';
    }
    if (/sign-up/i.test(factor.label || '')) {
      return 'Raise contract acres inside the 10 km ring (farmer LOIs).';
    }
    return 'Raise sign-up density inside 10 km, improve Napier net vs existing crops, or cut haul / competition overlap.';
  }

  return `Improve ${String(factor.label || 'this factor').toLowerCase()} toward the rule that scores 100.`;
}

/**
 * Flatten every active factor into ledger rows with points earned / available / lost.
 * @returns {{ factors: object[], parts: object[], dataConfidence: object, topLost: object[] }}
 */
export function buildScoreLedger(S, I = {}) {
  const weights = S?.weights || DEFAULT_WEIGHTS;
  const parts = S?.parts || {};
  const evidence = I.evidence || {};
  const evidenceByPart = {
    economics: false,
    offtake: !!evidence.offtake,
    feedstock: !!evidence.feedstock,
    water: !!evidence.water,
    power: !!I.powerConfirmed,
  };

  const factors = [];
  const partRows = [];

  for (const [partId, weightPct] of Object.entries(weights)) {
    const part = parts[partId];
    if (!part) continue;
    const partAvailable = weightPct;
    const partEarned = fin(part.v) ? round2(part.v * weightPct) : 0;
    const partLost = round2(partAvailable - partEarned);
    const partStatus = factorStatus(part.status, { evidence: evidenceByPart[partId] });
    partRows.push({
      id: partId,
      label: PART_NAMES[partId] || partId,
      weightPct,
      earned: partEarned,
      available: partAvailable,
      lost: partLost,
      status: partStatus,
      score100: fin(part.v) ? Math.round(part.v * 100) : null,
    });

    const rawFactors = (part.factors || []).filter(f => !f.dropped && (f.weight || 0) > 0);
    const weightSum = rawFactors.reduce((s, f) => s + f.weight, 0) || 100;
    for (const f of rawFactors) {
      const share = f.weight / weightSum;
      const available = round2(weightPct * share);
      const knownVal = f.known === false ? null : f.value;
      const earned = fin(knownVal) ? round2(available * clamp01(knownVal)) : 0;
      const lost = round2(available - earned);
      const { measured, unit, measuredText } = resolveMeasured(f, partId, I);
      const status = resolveFactorStatus(f, partId, I, evidenceByPart);
      const { sourceName, sourceDate } = inferSource(f, partId, status);
      const row = {
        id: `${partId}:${f.label}`,
        partId,
        partLabel: PART_NAMES[partId] || partId,
        label: f.label,
        measured,
        unit,
        measuredText,
        rule: inferRule(f),
        earned,
        available,
        lost,
        sourceName,
        sourceDate,
        status,
        basis: f.basis || null,
        formula: f.formula || fillFormula(f, measured, unit, earned, available, measuredText),
        weight: f.weight,
        value: knownVal,
        score100: fin(knownVal) ? Math.round(clamp01(knownVal) * 100) : null,
        known: f.known !== false && fin(knownVal),
        inputs: f.inputs || null,
      };
      row.winBack = winBackText(row, partId, I);
      factors.push(row);
    }
  }

  // dataConfidence = share of points EARNED (Pin A ≈ 86.8), not of 100 available.
  // Model 9.3: Confirmed (policy) counts as Confirmed.
  const totalEarned = factors.reduce((s, f) => s + (fin(f.earned) ? f.earned : 0), 0);
  const byStatus = { Confirmed: 0, Mapped: 0, Estimate: 0 };
  for (const f of factors) {
    if (!(fin(f.earned) && f.earned > 0)) continue;
    const bucket = isConfirmedStatus(f.status) ? 'Confirmed'
      : f.status === 'Mapped' ? 'Mapped'
        : 'Estimate';
    byStatus[bucket] += f.earned;
  }
  const denom = totalEarned > 0 ? totalEarned : 1;
  const dataConfidence = {
    confirmed: round1(100 * byStatus.Confirmed / denom),
    mapped: round1(100 * byStatus.Mapped / denom),
    estimate: round1(100 * byStatus.Estimate / denom),
    points: {
      confirmed: round2(byStatus.Confirmed),
      mapped: round2(byStatus.Mapped),
      estimate: round2(byStatus.Estimate),
      total: round2(totalEarned),
    },
  };
  // Headline % = confirmed + mapped share of earned points.
  dataConfidence.score = round1(dataConfidence.confirmed + dataConfidence.mapped);

  const topLost = [...factors]
    .filter(f => fin(f.lost) && f.lost > 0)
    .sort((a, b) => b.lost - a.lost)
    .slice(0, 3)
    .map(f => ({
      id: f.id,
      label: f.label,
      partLabel: f.partLabel,
      lost: f.lost,
      fix: f.winBack,
      status: f.status,
    }));

  return { factors, parts: partRows, dataConfidence, topLost };
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function fillFormula(f, measured, unit, earned, available, measuredText) {
  const bits = [];
  if (measuredText) bits.push(`measured ${measuredText}`);
  else if (typeof measured === 'string') bits.push(`measured ${measured}`);
  else if (fin(measured)) bits.push(`measured ${measured}${unit ? ` ${unit}` : ''}`);
  if (fin(f.value)) bits.push(`scaled ${Math.round(clamp01(f.value) * 100)}/100`);
  if (fin(f.weight)) bits.push(`weight ${f.weight}% of part`);
  if (fin(earned) && fin(available)) bits.push(`earned ${earned} of ${available} pts`);
  return bits.join(' · ') || (f.basis || '');
}

/** Attach ledger fields onto a siteScore result (mutates and returns S). */
export function attachScoreLedger(S, I = {}) {
  if (!S?.parts) return S;
  const ledger = buildScoreLedger(S, I);
  S.dataConfidence = ledger.dataConfidence;
  S.ledger = ledger;
  // Enrich each part.factors in place with ledger fields (additive).
  for (const row of ledger.factors) {
    const part = S.parts[row.partId];
    const f = (part?.factors || []).find(x => x.label === row.label);
    if (!f) continue;
    Object.assign(f, {
      measured: row.measured,
      unit: row.unit,
      measuredText: row.measuredText,
      rule: row.rule,
      earned: row.earned,
      available: row.available,
      lost: row.lost,
      sourceName: row.sourceName,
      sourceDate: row.sourceDate,
      status: row.status,
      winBack: row.winBack,
      formula: row.formula,
      score100: row.score100,
    });
  }
  return S;
}
