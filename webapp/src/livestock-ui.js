// Cow-dung sources panel: mapped goshalas, dairy farms and cattle sheds with estimated dung supply.
import { esc } from './app.js';
import { livestockSupply, LIVESTOCK_LABEL } from './livestock-sites.js';
import { meta } from './config/model-config.js';

const n = (x, d = 0) => Number.isFinite(x) ? x.toLocaleString('en-IN', { maximumFractionDigits: d }) : '–';
const rng = (o, d = 0) => `${n(o.low, d)}–${n(o.high, d)}`;

export function livestockHTML({ live, estimates, I, model81 }) {
  const err = live.err?.livestock, L = live.livestock;
  const retry = '<button class="link" data-retry-source="livestock">Retry</button>';
  if (!L) return err ? `<p class="validation">Goshala and dairy-farm search unavailable (${esc(err)}). ${retry}</p>` : '<p class="muted">Searching OpenStreetMap for goshalas, dairy farms and cattle sheds…</p>';
  const S = livestockSupply(L.sites, I.radius), partial = Object.values(L.parts || {}).some(p => !p.ok || p.limited);
  const dung = I.mix?.cattle_dung > 0, o = estimates.feedstock?.others?.find(x => x.id === 'cattle_dung');
  const dd = S.tpdCbg.high < 1 ? 3 : 1;
  const dens = estimates.records?.dairyDensityPerKm2, census = live.livestockCensus;
  const head = `<p><b>${S.count}</b> mapped site${S.count === 1 ? '' : 's'} within ${I.radius} km (${Object.entries(S.byKind).filter(([, v]) => v.count).map(([k, v]) => `${v.count} ${LIVESTOCK_LABEL[k].toLowerCase()}`).join(', ') || 'none'}).${L.radiusKm < 50 ? ` The search used a reduced ${L.radiusKm} km radius.` : ''}${L.truncated ? ' Showing the nearest 150 only.' : ''}</p>`;
  const sizing = S.count ? `<div class="kv"><div><span>Estimated herd</span><b>${n(S.head.base)}</b><small>${rng(S.head)} head</small></div><div><span>Dung you could procure</span><b>${n(S.annualT.base)} t/yr</b><small>${rng(S.annualT)} t/yr</small></div><div><span>CBG it could support</span><b>${n(S.tpdCbg.base, dd)} TPD</b><small>${rng(S.tpdCbg, dd)} TPD · ${n(100 * S.tpdCbg.base / Math.max(1, I.tpd), 1)}% of the ${n(I.tpd, 0)} TPD plant (about ${n(S.ratio, 0)} t of dung per tonne of CBG)</small></div></div>` : '<p class="muted">No goshala or dairy farm is mapped in OpenStreetMap inside this radius. That is not proof there are none: rural coverage is incomplete. Enter a surveyed dung supply in the feedstock mix, or ask the District Animal Husbandry Officer for a goshala and dairy list.</p>';
  const mixLine = !model81 ? '<p class="hint">Cow-dung supply sizing feeds the score under Model 8.1 (beta). On screening-7.3k these sites are shown for reference only.</p>'
    : dung && o ? `<p class="hint">Cow dung is ${Math.round(o.share * 100)}% of your gas mix and is scored at ${n(o.coverage, 2)}× of its requirement${o.auto ? ' from these sites' : ' from the supply you entered'}.</p>`
    : S.count ? '<p class="hint">Cow dung is not in your feedstock mix, so it does not change the score. Give it a gas share in the mix to use these sites.</p>' : '';
  const rows = S.rows.slice(0, 15).map(r => `<tr><td>${esc(r.name || '(unnamed)')}</td><td>${esc(LIVESTOCK_LABEL[r.kind])}</td><td>${n(r.d, 1)} km</td><td>${n(r.head.base)}${r.headObserved ? ' (mapped)' : ' (assumed)'}</td><td>${n(r.dungT.low)}–${n(r.dungT.high)}</td></tr>`).join('');
  const table = rows ? `<div class="tbl"><table><thead><tr><th>Site</th><th>Type</th><th>Distance</th><th>Herd</th><th>Dung t/yr</th></tr></thead><tbody>${rows}</tbody></table></div>${S.count > 15 ? `<p class="hint">Nearest 15 of ${S.count} sites. All count in the totals.</p>` : ''}` : '';
  const density = Number.isFinite(dens) && dens > 0 && census ? `<p class="hint">District bovine density used for fodder competition: ${n(dens, 0)} per km² (${esc(census.district)}, Livestock Census ${esc(census.censusYear || '2019')}; district average, not the catchment${census.notes ? `. ${esc(census.notes)}` : ''}).</p>`
    : `<p class="hint">District bovine density is not available for ${esc(live.place?.district || 'this district')}: the census snapshot has no head count with area, so fodder competition from dairy is not applied. Enter it in the scenario to apply it.</p>`;
  return `${partial ? `<p class="validation">The search was partial${err ? ` (${esc(err)})` : ''}. ${retry}</p>` : ''}${head}${sizing}${mixLine}${table}${density}<p class="hint">${esc(meta('livestock_sites').source)}</p>`;
}
