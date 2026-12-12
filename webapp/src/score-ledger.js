/**
 * UI 9.2 score ledger: enrich each score factor with measured/rule/earned/lost/source/status
 * and dataConfidence. Pure post-processing — does not change siteScore math.
 * (No import from sitescore.js — attachScoreLedger is called from there.)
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

/** Map engine status / step → Confirmed | Mapped | Estimate. */
export function factorStatus(raw, { evidence = false, partStatus = null } = {}) {
  if (evidence) return 'Confirmed';
  const s = String(raw || partStatus || '').toLowerCase().trim();
  if (s === 'confirmed' || s === 'user confirmed' || s === 'user-confirmed') return 'Confirmed';
  if (s === 'mapped' || s === 'live' || s === 'snapshot') return 'Mapped';
  return 'Estimate';
}

function round1(x) {
  return fin(x) ? Math.round(x * 10) / 10 : null;
}

function round2(x) {
  return fin(x) ? Math.round(x * 100) / 100 : null;
}

/** Parse a leading measured figure from factor basis text when no explicit measured is set. */
function inferMeasured(factor) {
  if (fin(factor.measured)) {
    return { measured: factor.measured, unit: factor.unit || null };
  }
  const b = String(factor.basis || '');
  const money = b.match(/₹\s*([\d,.]+)\s*\/\s*kg/i);
  if (money) return { measured: Number(money[1].replace(/,/g, '')), unit: '₹/kg' };
  const pct = b.match(/([\d.]+)\s*%/);
  if (pct && /sign-up|share|overlap|certainty|placeable/i.test(b)) {
    return { measured: Number(pct[1]), unit: '%' };
  }
  const km = b.match(/([\d.]+)\s*km/i);
  if (km) return { measured: Number(km[1]), unit: 'km' };
  const ratio = b.match(/=\s*([\d.]+)\s*×/);
  if (ratio) return { measured: Number(ratio[1]), unit: '×' };
  const depth = b.match(/([\d.]+)\s*m\b/);
  if (depth && /water|depth|level|trend/i.test(b)) return { measured: Number(depth[1]), unit: 'm' };
  if (fin(factor.value)) return { measured: round1(factor.value * 100), unit: 'score pts /100' };
  return { measured: null, unit: null };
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

function inferSource(factor, partId, part) {
  if (factor.sourceName || factor.source) {
    return {
      sourceName: factor.sourceName || factor.source,
      sourceDate: factor.sourceDate || factor.date || null,
    };
  }
  const step = String(factor.step || part?.status || '').toLowerCase();
  const defaults = {
    economics: { sourceName: 'Route economics model', sourceDate: null },
    offtake: { sourceName: 'GAIL / GOBARdhan offtake model', sourceDate: null },
    feedstock: { sourceName: step === 'live' ? 'Napier H3 grid + farmer economics' : 'Feedstock screening model', sourceDate: null },
    water: { sourceName: 'CGWB / state GW assessment', sourceDate: part?.note?.match(/GWRA-(\d{4})/)?.[0] || 'GWRA-2025' },
    power: { sourceName: step === 'mapped' || part?.status === 'mapped' ? 'Mapped DISCOM substations' : 'Power connection model', sourceDate: null },
  };
  return defaults[partId] || { sourceName: PART_NAMES[partId] || partId, sourceDate: null };
}

/** Plain-language win-back when points are lost. */
export function winBackText(factor, partId) {
  if (factor.winBack) return factor.winBack;
  if (!(fin(factor.lost) && factor.lost > 0.05)) return 'Already at full points for this factor.';
  const byPart = {
    power: 'Get a DISCOM feasibility letter for a nearer ≥33 kV bay, or shorten the line route.',
    water: 'Test pin water level and yield, or move toward a safer extraction category / permitted surface source.',
    feedstock: 'Raise sign-up density inside 10 km, improve Napier net vs existing crops, or cut haul / competition overlap.',
    offtake: 'Firm more placeable offtake (pipeline entry or cascade stations) so certainty covers 100% of output.',
    economics: 'Lower net all-in ₹/kg on this route (delivery, power, feedstock or capital).',
  };
  const tip = byPart[partId] || `Improve ${factor.label.toLowerCase()} toward the rule that scores 100.`;
  if (factor.status === 'Estimate') {
    return `${tip} Then file proof so the status moves from Estimate toward Confirmed.`;
  }
  return tip;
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
      const { measured, unit } = inferMeasured(f);
      const { sourceName, sourceDate } = inferSource(f, partId, part);
      const status = factorStatus(f.step || f.status || part.status, {
        evidence: evidenceByPart[partId],
        partStatus: part.status,
      });
      const row = {
        id: `${partId}:${f.label}`,
        partId,
        partLabel: PART_NAMES[partId] || partId,
        label: f.label,
        measured,
        unit,
        rule: inferRule(f),
        earned,
        available,
        lost,
        sourceName,
        sourceDate,
        status,
        basis: f.basis || null,
        formula: f.formula || fillFormula(f, measured, unit, earned, available),
        weight: f.weight,
        value: knownVal,
        known: f.known !== false && fin(knownVal),
        inputs: f.inputs || null,
      };
      row.winBack = winBackText(row, partId);
      factors.push(row);
    }
  }

  const totalAvailable = factors.reduce((s, f) => s + (f.available || 0), 0) || 100;
  const byStatus = { Confirmed: 0, Mapped: 0, Estimate: 0 };
  for (const f of factors) byStatus[f.status] = (byStatus[f.status] || 0) + (f.available || 0);
  const dataConfidence = {
    confirmed: round1(100 * byStatus.Confirmed / totalAvailable),
    mapped: round1(100 * byStatus.Mapped / totalAvailable),
    estimate: round1(100 * byStatus.Estimate / totalAvailable),
    points: {
      confirmed: round2(byStatus.Confirmed),
      mapped: round2(byStatus.Mapped),
      estimate: round2(byStatus.Estimate),
      total: round2(totalAvailable),
    },
  };
  // Headline % = confirmed + mapped share (proof or official map).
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

function fillFormula(f, measured, unit, earned, available) {
  const bits = [];
  if (fin(measured)) bits.push(`measured ${measured}${unit ? ` ${unit}` : ''}`);
  if (fin(f.value)) bits.push(`score ${Math.round(clamp01(f.value) * 100)}/100`);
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
      rule: row.rule,
      earned: row.earned,
      available: row.available,
      lost: row.lost,
      sourceName: row.sourceName,
      sourceDate: row.sourceDate,
      status: row.status,
      winBack: row.winBack,
      formula: row.formula,
    });
  }
  return S;
}
