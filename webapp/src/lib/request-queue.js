// Live site jobs. Static files never enter this queue. Queued work is discarded when the selected pin closes.
export const SITE_JOB_LIMIT = 10;
let active = 0;
const queue = [];

export function isStaticSiteUrl(url) {
  const path = String(url || '').split('?')[0];
  return /(?:^|\/)data\/(?:napier\/|snapshots\/|[^/]+\.json$|[^/]+\.geojson$)/.test(path);
}

export async function siteJob(work, signal) {
  signal?.throwIfAborted();
  if (active < SITE_JOB_LIMIT) active++;
  else await new Promise((resolve, reject) => {
    const job = { resolve: () => { signal?.removeEventListener('abort', abort); resolve(); } };
    const abort = () => { const i = queue.indexOf(job); if (i >= 0) queue.splice(i, 1); reject(signal.reason); };
    queue.push(job); signal?.addEventListener('abort', abort, { once: true });
  });
  try { signal?.throwIfAborted(); return await work(); } finally { const next = queue.shift(); if (next) next.resolve(); else active--; }
}

/** Static data files run immediately; live APIs share the siteJob pool. */
export function siteFetch(url, work, signal) {
  if (isStaticSiteUrl(url)) return Promise.resolve().then(work);
  return siteJob(work, signal);
}
