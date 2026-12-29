/**
 * Which /api/refresh jobs can change evaluateSite inputs (via buildIndex → analyse).
 *
 * **gobardhan** — plants, IP/SV, GA intake/residual (primary score / offtake path).
 * Megha layers and gobardhan-kvks refresh map tiles and KVK points; they do not
 * replace the GOBARdhan GA/plant index that `analyse()` uses for screening scores.
 * Operator manual-review rows (BGL, Torrent, …) keep bundled CGD snapshots.
 */
export const REFRESH_SCORE_SOURCE_IDS = new Set(['gobardhan']);

/** @param {{ id?: string, status?: string }[]} sources */
export function scoreRelevantRefreshFailures(sources = []) {
  return sources.filter((s) => s?.status === 'failed' && REFRESH_SCORE_SOURCE_IDS.has(s.id));
}

/**
 * True when the client did not get a successful gobardhan harvest (whole-request
 * failure, unreadable body, or sources list missing gobardhan / gobardhan failed).
 * @param {{ id?: string, status?: string }[] | null | undefined} sources
 */
export function siteRefreshFailedForScore(sources) {
  if (sources == null) return true;
  if (!Array.isArray(sources)) return true;
  const gob = sources.find((s) => s.id === 'gobardhan');
  if (!gob) return true;
  return gob.status === 'failed';
}