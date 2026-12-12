/**
 * UI 9.2 Checks & evidence — top factors as documentary checks.
 * Confirming a check (proof on file) marks that factor Confirmed and moves its
 * earned points into dataConfidence.confirmed.
 */
import { buildScoreLedger } from './score-ledger.js';

const fin = Number.isFinite;
const CHECK_COUNT = 11;

/** What a filed document must say for each factor family. */
const DOCUMENT_MUST_SAY = {
  'economics:Net all-in ₹/kg': 'EPC / offtake / feedstock quotes that lock the all-in ₹/kg used in the score',
  'offtake:Offtake certainty': 'Signed Tripartite / GAIL offtake letter naming buyer, volume and route',
  'water:Extraction category': 'CGWB / state GWD category letter for the plant mandal',
  'feedstock:Farmer economics': 'Signed farmer LOI or contract stating farm-gate and acreage',
  'power:Road km to ≥33 kV': 'DISCOM feasibility / bay allotment with road distance to ≥33 kV',
  'feedstock:Sign-up share': 'Village-wise Napier signup register totaling the contract target',
  'feedstock:Average haul road km': 'Haul rate sheet or logistics bid with average road km',
  'feedstock:Zone water assurance': 'Irrigation / canal command note for the procurement zone',
  'feedstock:Competition overlap': 'Competitor plant feedstock declarations or GOBARdhan extract',
  'feedstock:Liquid manure land': 'LFOM buyer list / MoUs covering digestate acres',
  'power:Voltage ≥33 kV': 'Substation single-line diagram confirming ≥33 kV supply',
  'water:Need vs source': 'Hydrogeology bore-test report meeting plant make-up m³/day',
};

const DEFAULT_MUST = 'Primary document that confirms the measured value used in the score';

/**
 * Build up to 11 checks from the score ledger, ordered by available points (desc).
 * @param {object} S score object (with or without ledger)
 * @param {object} I basis inputs (may include evidenceFactorProofs)
 * @param {object} [proofs] optional map factorId → { proofId, proofName, addedAt, status }
 */
export function buildEvidenceChecks(S, I = {}, proofs = null) {
  const ledger = S?.ledger || buildScoreLedger(S, I);
  const stored = proofs || I.evidenceFactorProofs || {};
  const ranked = [...(ledger.factors || [])]
    .filter(f => fin(f.available) && f.available > 0)
    .sort((a, b) => b.available - a.available || b.earned - a.earned)
    .slice(0, CHECK_COUNT);

  const checks = ranked.map((f, i) => {
    const proof = stored[f.id] || null;
    const confirmed = !!(proof && (proof.status === 'Confirmed' || proof.proofId));
    const status = confirmed ? 'Confirmed' : (f.status || 'Estimate');
    return {
      rank: i + 1,
      id: f.id,
      factorId: f.id,
      partId: f.partId,
      partLabel: f.partLabel,
      label: f.label,
      documentMustSay: DOCUMENT_MUST_SAY[f.id] || DEFAULT_MUST,
      modelAssumes: f.measuredText
        || (fin(f.measured) ? `${f.measured}${f.unit ? ` ${f.unit}` : ''}` : (f.basis || f.rule || 'Planning prior')),
      earned: f.earned,
      available: f.available,
      lost: f.lost,
      pointsBacked: f.earned,
      rsBacked: f.partId === 'economics' && fin(f.measured) ? f.measured : null,
      status,
      priorStatus: f.status,
      proofName: proof?.proofName || null,
      proofId: proof?.proofId || null,
      addedAt: proof?.addedAt || null,
      winBack: f.winBack || null,
    };
  });

  return {
    checks,
    dataConfidence: ledger.dataConfidence,
    ledger,
  };
}

/**
 * Apply proof confirmations onto inputs so buildScoreLedger marks factors Confirmed.
 * Mutates a shallow copy of I.
 */
export function withConfirmedFactors(I = {}, proofs = null) {
  const stored = proofs || I.evidenceFactorProofs || {};
  const confirmedIds = Object.entries(stored)
    .filter(([, p]) => p && (p.status === 'Confirmed' || p.proofId))
    .map(([id]) => id);
  return {
    ...I,
    evidenceFactorProofs: stored,
    confirmedFactorIds: confirmedIds,
  };
}

/**
 * Recompute dataConfidence after confirming one factor (for tests / live update).
 * Returns { before, after, deltaConfirmedPoints }.
 */
export function confidenceAfterConfirm(S, I, factorId, proof = { proofId: 'test', proofName: 'test.pdf', status: 'Confirmed', addedAt: new Date().toISOString() }) {
  const before = buildScoreLedger(S, I).dataConfidence;
  const proofs = { ...(I.evidenceFactorProofs || {}), [factorId]: proof };
  const afterI = withConfirmedFactors(I, proofs);
  const after = buildScoreLedger(S, afterI).dataConfidence;
  const factor = (S.ledger || buildScoreLedger(S, I)).factors.find(f => f.id === factorId);
  return {
    before,
    after,
    factor,
    deltaConfirmedPoints: (after.points?.confirmed || 0) - (before.points?.confirmed || 0),
  };
}

/**
 * Confidence ladder: today + after each next unconfirmed check (largest available first).
 */
export function confidenceLadder(S, I = {}, proofs = null) {
  const { checks, dataConfidence } = buildEvidenceChecks(S, I, proofs);
  const ladder = [{ label: 'Today', confirmedPts: dataConfidence.points?.confirmed || 0, score: dataConfidence.score }];
  let running = { ...(I.evidenceFactorProofs || {}), ...(proofs || {}) };
  let conf = dataConfidence;
  for (const c of checks) {
    if (c.status === 'Confirmed') continue;
    running = {
      ...running,
      [c.id]: { proofId: `pending:${c.id}`, proofName: 'next', status: 'Confirmed', addedAt: null },
    };
    conf = buildScoreLedger(S, withConfirmedFactors(I, running)).dataConfidence;
    ladder.push({
      label: c.label,
      factorId: c.id,
      confirmedPts: conf.points?.confirmed || 0,
      score: conf.score,
      earned: c.earned,
    });
  }
  return ladder;
}

export { CHECK_COUNT, DOCUMENT_MUST_SAY };
