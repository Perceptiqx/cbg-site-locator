/** Node / replay parity: browser fetch bodies → feasibility live shapes (no live.js fetch). */
export { osmAroundFromApiBody } from './osm.js';

export function livestockFromApiBody(d) {
  if (!d || d.error) throw new Error(d?.error || 'Livestock body invalid');
  if (d.parts?.livestock && d.parts.livestock.ok === false) {
    throw new Error(d.parts.livestock.error || 'Livestock lookup unavailable');
  }
  return {
    source: d.source,
    fetched: d.fetched,
    parts: d.parts,
    radiusKm: d.parts?.livestock?.radiusKm ?? 50,
    sites: (d.livestock || []).map(s => ({ ...s, c: s.at })),
    count: d.livestockCount ?? (d.livestock || []).length,
    truncated: !!d.livestockTruncated,
  };
}