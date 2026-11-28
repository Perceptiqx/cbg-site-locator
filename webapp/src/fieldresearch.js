// AI field research block for the feasibility card: Claude + web search via /api/research.
import { esc, toast } from './app.js';
import {siteJob} from './lib/request-queue.js';
import { research, researchCached } from './live.js';

const safeURL = u => (/^https?:\/\//i.test(u || '') ? u : null);
const src = u => (safeURL(u) ? ` <a class="src" href="${esc(u)}" target="_blank" rel="noopener" title="${esc(u)}">source ↗</a>` : '');
const cell = v => esc(v == null || v === '' ? '–' : v);
const running = new Set();
export const isRunning = (pt, tpd) => running.has(`${pt}:${tpd}`);

/** HTML for the block. place: /api/place answer or null. */
export function researchHTML(pt, tpd, place, err = '') {
  const key = `${pt}:${tpd}`;
  if (running.has(key)) return `<div class="loading-row"><span class="spinner sm"></span>Searching the web for this location… usually 30–120 seconds.</div>`;
  const hit = researchCached(pt, tpd);
  if (hit) return resultHTML(hit) + `<div class="row-btns"><button class="chip" data-ai>Run again</button></div>`;
  const where = place ? [place.village, place.mandal, place.district].filter(Boolean).join(', ') : '';
  return `${err ? `<p class="err">${esc(err)}</p>` : ''}
    <p class="hint">The selected provider searches government and news sources for ${where ? `<b>${esc(where)}</b>` : 'this location'}: crops by season, groundwater category, substations, sugar mills and other residue sources, land and lease rates. Every fact comes with a link. Needs the site passcode. A run typically takes 1–3 minutes; API charges depend on provider/model/usage; the answer is saved in this browser for the point and plant size.</p>
    <button class="wide" data-ai>✦ Run AI field research for ${tpd} TPD</button>`;
}

/** Runs the agent; rerender() is called on start, finish and failure with an optional error. */
export async function runResearch(pt, tpd, place, context, rerender, signal) {
  const key = `${pt}:${tpd}`;
  if (running.has(key)) return;
  running.add(key); rerender();
  try {
    await siteJob(()=>research(pt,tpd,place||{},context,{signal}),signal);
    running.delete(key); toast('AI research finished'); rerender();
  } catch (e) {
    running.delete(key); rerender(e.message);
  }
}

function resultHTML(d) {
  const r = d.result;
  const head = `<p class="hint">Searched ${esc(new Date(d.searched_at).toLocaleString('en-IN'))} · ${esc(d.model)} · ${d.seconds}s · ${d.sources?.length || 0} sources</p>`;
  if (!r) return head + `<pre class="raw">${esc(d.raw || 'No answer')}</pre>`;
  const table = (rows, cols) => rows?.length ? `<div class="tbl-wrap"><table class="cmp mini ai"><thead><tr>${cols.map(([l]) => `<th>${l}</th>`).join('')}<th></th></tr></thead><tbody>${rows.map(x => `<tr>${cols.map(([, k]) => `<td>${cell(x[k])}</td>`).join('')}<td>${src(x.source)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nothing found.</p>';
  const gw = r.groundwater;
  return `${head}
    <p>${esc(r.summary || '')}</p>
    <h4>Crops</h4>${table(r.crops, [['Crop', 'crop'], ['Season', 'season'], ['Area', 'area'], ['Year', 'year']])}
    ${r.irrigation?.summary ? `<h4>Irrigation</h4><p>${esc(r.irrigation.summary)}${src(r.irrigation.source)}</p>` : ''}
    <h4>Groundwater</h4><p>${gw ? `${gw.depth_m ? `<b>${esc(gw.depth_m)} m</b> ${esc(gw.season_or_date || '')} · ` : ''}${gw.category ? `Category: <b>${esc(gw.category)}</b> · ` : ''}${esc(gw.summary || '')}${src(gw.source)}` : '–'}</p>
    <h4>Power</h4>${table(r.power, [['Substation / line', 'name'], ['Voltage', 'voltage'], ['km (est.)', 'distance_km_est']])}
    <h4>Feedstock sources</h4>${table(r.feedstock_sources, [['Name', 'name'], ['Type', 'type'], ['Capacity', 'capacity'], ['Residue', 'residue'], ['t/day (est.)', 'est_residue_tpd'], ['km (est.)', 'distance_km_est']])}
    ${r.land ? `<h4>Land</h4><p>${esc(r.land.summary || '')}${r.land.lease_rate ? ` Lease: <b>${esc(r.land.lease_rate)}</b>.` : ''}${src(r.land.source)}</p>` : ''}
    ${r.risks?.length ? `<h4>Risks</h4><ul class="ai-list">${r.risks.map(x => `<li>${esc(x.text)}${src(x.source)}</li>`).join('')}</ul>` : ''}
    ${r.opportunities?.length ? `<h4>Opportunities</h4><ul class="ai-list">${r.opportunities.map(x => `<li>${esc(x.text)}${src(x.source)}</li>`).join('')}</ul>` : ''}
    ${r.score_inputs ? `<h4>Unconfirmed suggested inputs (not used in scoring)</h4><table class="fields compact">
      <tr><th>Groundwater category</th><td>${cell(r.score_inputs.groundwater_category)}${src(r.score_inputs.source)}</td></tr>
      <tr><th>Cash-crop competition</th><td>${cell(r.score_inputs.competing_cash_crops)}</td></tr>
      <tr><th>Lease rate, ₹/acre/yr</th><td>${cell(r.score_inputs.lease_rate_inr_per_acre_yr)}</td></tr></table>` : '<p class="hint">This run predates score inputs. Run again for fresh suggestions.</p>'}
    <details><summary>All sources (${d.sources?.length || 0})</summary><ul class="ai-list">${(d.sources || []).map(s => safeURL(s.url) ? `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>${s.page_age ? ` <small>${esc(s.page_age)}</small>` : ''}</li>` : '').join('')}</ul></details>
    <p class="hint">AI output: check figures against the linked sources before using them in the DPR.</p>`;
}
