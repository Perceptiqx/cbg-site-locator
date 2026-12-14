/**
 * Model 8.8 score / money colour bands.
 * Used by map pins, shortlist, and (once mockups land) Decision / Money screens.
 * Pure helpers — no DOM.
 */

/** Model 9.0 verdict bands (cut-points unchanged; labels are the audit verdict words). */
const SCORE_BANDS = [
  { id: 'strong', min: 80, max: 100, label: 'Strong', verdict: 'Strong', color: '#1B7F4C', text: '#14603A', bg: '#DCF0E3' },
  { id: 'good', min: 60, max: 79, label: 'Feasible with conditions', verdict: 'Feasible with conditions', color: '#3C7FA8', text: '#1F6E95', textAlt: '#1F5F85', bg: '#DDEBF4' },
  { id: 'watch', min: 40, max: 59, label: 'Possible but weak', verdict: 'Possible but weak', color: '#D08A1C', text: '#7A4300', bg: '#F6E3C7' },
  { id: 'problem', min: 0, max: 39, label: 'Not recommended', verdict: 'Not recommended', color: '#B3261E', text: '#8F1D17', bg: '#F5D9D6' },
];

/** ₹/kg profit bands (Money). Watch shows as "Thin"; Problem as "Loss-making". */
const MONEY_BANDS = [
  { id: 'strong', min: 15, label: 'Strong', word: 'Strong', color: '#1B7F4C', text: '#14603A', bg: '#DCF0E3' },
  { id: 'good', min: 5, label: 'Good', word: 'Good', color: '#3C7FA8', text: '#1F6E95', textAlt: '#1F5F85', bg: '#DDEBF4' },
  { id: 'watch', min: 0, label: 'Watch', word: 'Thin', color: '#D08A1C', text: '#7A4300', bg: '#F6E3C7' },
  { id: 'problem', min: -Infinity, label: 'Problem', word: 'Loss-making', color: '#B3261E', text: '#8F1D17', bg: '#F5D9D6' },
];

const fin = v => Number.isFinite(v);

/**
 * @param {number|null|undefined} s score 0–100
 * @returns {{ id: string, label: string, color: string, text: string, textAlt?: string, bg: string, score: number|null }}
 */
/**
 * @param {number|null|undefined} s score 0–100
 * @param {{ bandCap?: number|null, blockStrong?: boolean }} [opts]
 * Model 9.0: when power is unknown, blockStrong / bandCap ≤ 79 so the label can never be Strong.
 */
export function scoreBand(s, opts = {}) {
  if (!fin(s)) {
    return { id: 'unknown', label: '—', color: '#56635B', text: '#56635B', bg: '#E2E5DF', score: null };
  }
  let score = Math.max(0, Math.min(100, s));
  if (opts.blockStrong || fin(opts.bandCap)) {
    const cap = fin(opts.bandCap) ? opts.bandCap : 79;
    score = Math.min(score, cap);
  }
  const band = SCORE_BANDS.find(b => score >= b.min && score <= b.max) || SCORE_BANDS[SCORE_BANDS.length - 1];
  return { ...band, score, blockedStrong: !!(opts.blockStrong || (fin(opts.bandCap) && s >= 80)) };
}

/**
 * @param {number|null|undefined} marginKg profit ₹/kg
 * @returns {{ id: string, label: string, word: string, color: string, text: string, textAlt?: string, bg: string, marginKg: number|null }}
 */
export function moneyBand(marginKg) {
  if (!fin(marginKg)) {
    return { id: 'unknown', label: '—', word: '—', color: '#56635B', text: '#56635B', bg: '#E2E5DF', marginKg: null };
  }
  const band = MONEY_BANDS.find(b => marginKg >= b.min) || MONEY_BANDS[MONEY_BANDS.length - 1];
  return { ...band, marginKg };
}

/** Hex for map pins / shortlist chips (score colour only). */
export function scoreBandColor(s) {
  return scoreBand(s).color;
}

export { SCORE_BANDS, MONEY_BANDS };
