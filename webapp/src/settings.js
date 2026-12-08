import { app, $, esc, toast } from './app.js';
import { store } from './lib/store.js';
import { modal } from './tools.js';
import { prepareFeatures, applyFilters } from './mapcore.js';
import { buildIndex } from './analysis.js';
import { clearLiveCache, setResearchPass } from './live.js';
import { clearLandCache } from './live/landcover.js';
import { clearEnvCache } from './live/env.js';
import { clearOsmCache } from './live/osm.js';
import { clearIndustryCache } from './live/industries.js';
import { loadManifest, snapshotAgeInfo } from './live/snapshots.js';
import { getScoringModel, setScoringModel, SCORING_MODELS, getRouteWeights, setRouteWeights, normaliseRouteWeights, ROUTE_MODES } from './config/scoring-mode.js';
import { ROUTE_PORTFOLIO } from './config/model-config.js';
import { locatorLayers, kvkLayers, gobardhanLayerIds } from '../shared/refresh-data.js';
import { GOBARDHAN_FEATURE_TYPES } from '../shared/gobardhan-features.js';

let refreshing = false;

const CATALOG_DATASETS = [
  { dataset: 'gobardhan', cadence: 'weekly', sourceUrl: 'https://gobardhan.gov.in/api/v1/public/locator', licence: 'Public DDWS / GOBARdhan' },
  { dataset: 'gobardhan_kvks', cadence: 'weekly', sourceUrl: 'https://gobardhan.gov.in/api/v1/public/kvks', licence: 'Public DDWS / GOBARdhan KVK map' },
  { dataset: 'cgd_stations', cadence: 'weekly', sourceUrl: 'https://mcgdplgis.com/server/rest/services/MeghaGas_Stations_for_Public_View/MapServer', licence: 'CGD operator GIS / directories' },
  { dataset: 'ga_station_absorption', cadence: 'monthly', sourceUrl: 'https://gobardhan.gov.in/api/v1/public/locator', licence: 'Derived H5/5.2.2' },
  { dataset: 'settlements', cadence: 'monthly', sourceUrl: 'https://www.openstreetmap.org/copyright', licence: 'ODbL 1.0 (OSM)' },
  { dataset: 'buildings', cadence: 'quarterly', sourceUrl: 'https://sites.research.google/open-buildings/', licence: 'CC BY-4.0 (Open Buildings / GHSL)' },
  { dataset: 'cropland_irrigation', cadence: 'quarterly', sourceUrl: 'https://planetarycomputer.microsoft.com/dataset/modis-13Q1-061', licence: 'CC BY-4.0 / LP DAAC' },
  { dataset: 'waterways', cadence: 'monthly', sourceUrl: 'https://indiawris.gov.in/', licence: 'ODbL 1.0 / India-WRIS' },
  { dataset: 'power_assets', cadence: 'monthly', sourceUrl: 'https://gisviewer.apiic.in/', licence: 'ODbL 1.0 / APIIC GIS' },
  { dataset: 'livestock', cadence: 'yearly', sourceUrl: 'https://data.gov.in/', licence: 'GODL-India (DAHD 2019)' },
  { dataset: 'policy', cadence: 'static', sourceUrl: 'https://gobardhan.gov.in/', licence: 'GOBARdhan Handbook 2026' },
];

const LIVE_PIN_SOURCES = [
  { dataset: 'flood', cadence: 'live per pin', sourceUrl: 'https://global-surface-water.appspot.com/', licence: 'JRC GSW + Copernicus DEM' },
  { dataset: 'groundwater', cadence: 'live per pin', sourceUrl: 'https://indiawris.gov.in/wris/#/groundWater', licence: 'CGWB / India-WRIS / NWDP' },
  { dataset: 'soil', cadence: 'live per pin', sourceUrl: 'https://docs.isric.org/globaldata/soilgrids/', licence: 'CC BY-4.0 (ISRIC WCS)' },
  { dataset: 'weather', cadence: 'live per pin', sourceUrl: 'https://open-meteo.com/en/docs/historical-weather-api', licence: 'CC BY-4.0 (Open-Meteo ERA5)' },
  { dataset: 'routes', cadence: 'live per pin', sourceUrl: 'https://project-osrm.org/docs/v26.5.0/http', licence: 'ODbL / OSRM driving routes' },
];

export function renderDataSourcesHTML(manifest = app.manifest, now = Date.now()) {
  const datasets = manifest?.datasets && typeof manifest.datasets === 'object' ? manifest.datasets : {};
  const rows = CATALOG_DATASETS.map(base => {
    const entry = datasets[base.dataset] ? { ...base, ...datasets[base.dataset] } : null;
    const age = snapshotAgeInfo(entry, now);
    const metaParts = [];
    if (entry?.records != null) metaParts.push(`${Number(entry.records).toLocaleString('en-IN')} records`);
    if (entry?.tiles != null) metaParts.push(`${entry.tiles} tiles`);
    if (entry?.checksum) metaParts.push(`sha ${String(entry.checksum).slice(0, 8)}`);
    return `<tr>
      <th><a href="${esc(entry?.sourceUrl || base.sourceUrl)}" target="_blank" rel="noopener">${esc(base.dataset)}</a><small>${esc(entry?.licence || base.licence)}</small></th>
      <td>${esc(entry?.cadence || base.cadence)}</td>
      <td><span class="pill ${age.tone}">${esc(age.label)}</span>${metaParts.length ? `<small>${esc(metaParts.join(' · '))}</small>` : '<small>Library defaults active (estimated)</small>'}</td>
    </tr>`;
  }).join('');

  const liveRows = LIVE_PIN_SOURCES.map(src => `<tr>
    <th><a href="${esc(src.sourceUrl)}" target="_blank" rel="noopener">${esc(src.dataset)}</a><small>${esc(src.licence)}</small></th>
    <td>${esc(src.cadence)}</td>
    <td><span class="pill ok">Live + per-site snapshot</span></td>
  </tr>`).join('');

  return `<div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Dataset &amp; source</th><th>Cadence</th><th>Status &amp; age</th></tr></thead><tbody>${rows}${liveRows}</tbody></table></div>`;
}

export function applyPublicSnapshot(s, { persist = false } = {}) {
  if (!s || typeof s !== 'object') return;
  const previous = store.get('publicSnapshot:v2');
  const incoming = Array.isArray(s.operatorUpdates) ? s.operatorUpdates : [];
  const oldUpdates = Array.isArray(previous?.operatorUpdates) ? previous.operatorUpdates : [];
  const updates = [...oldUpdates.filter(x => !incoming.some(y => y.id === x.id && y.sourceLayer === x.sourceLayer)), ...incoming];
  if (persist) {
    s = { ...s, operatorUpdates: updates };
    if (previous) s = { ...previous, ...s, layers: { ...(previous.layers || {}), ...(s.layers || {}) }, ga: s.ga || previous.ga, links: s.links || previous.links };
  }
  const publicPointLayers = new Set(['plants', 'ipsv', ...gobardhanLayerIds()]);
  for (const [id, fc] of Object.entries(s.layers || {})) {
    if (!publicPointLayers.has(id) || !Array.isArray(fc?.features) || !fc.features.length) continue;
    if (!fc.features.every(f => f?.geometry?.type === 'Point' && f.geometry.coordinates.length === 2 && f.geometry.coordinates.every(Number.isFinite) && f.properties?.id)) continue;
    app.raw[id] = structuredClone(fc);
    prepareFeatures(id);
    applyFilters(id);
  }
  for (const id of ['cng', 'mother', 'cgs']) {
    const rows = updates.filter(x => x.id === id), expected = id === 'cgs' ? 2 : id === 'mother' ? 2 : 1;
    if (rows.length !== expected) continue;
    const keep = (app.raw[id]?.features || []).filter(f => f.properties.operator !== 'Megha City Gas');
    const next = rows.flatMap(x => x.features);
    if (!next.length) continue;
    app.raw[id] = { type: 'FeatureCollection', features: [...keep, ...structuredClone(next)] };
    prepareFeatures(id);
    applyFilters(id);
  }
  if (s.ga && Object.keys(s.ga).length) app.ga = structuredClone(s.ga);
  if (s.links?.features) {
    app.links = structuredClone(s.links);
    app.map.getSource('ov-links')?.setData(app.links);
  }
  app.refreshStatus = s.sources || [];
  if (Array.isArray(s.manifestUpdates) && s.manifestUpdates.length) {
    const nextDatasets = { ...(app.manifest?.datasets || {}) };
    for (const m of s.manifestUpdates) {
      if (m?.dataset) nextDatasets[m.dataset] = { ...(nextDatasets[m.dataset] || {}), ...m };
    }
    app.manifest = { ...(app.manifest || {}), datasets: nextDatasets };
  }
  if (s.refreshed_at) app.manifest = { ...app.manifest, last_refresh: s.refreshed_at };
  if (persist && app.manifest) store.set('dataManifest:v1', app.manifest);
  buildIndex(app);
  document.dispatchEvent(new CustomEvent('data-changed'));
  if (persist && !store.set('publicSnapshot:v2', s)) toast('Data updated for this visit; browser storage is full.', 5000);
}

export function restorePublicSnapshot() {
  const s = store.get('publicSnapshot:v2');
  if (s) try { applyPublicSnapshot(s); } catch { store.del('publicSnapshot:v2'); }
}

function statusHTML() {
  return `<table class="cmp mini"><thead><tr><th>Source</th><th>Result</th></tr></thead><tbody>${(app.refreshStatus || []).map(s => `<tr><th><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.id)}</a></th><td>${esc(s.status)}${s.records != null ? ` · ${s.records} records` : ''}<small>${esc(s.source_date || s.checked_at || '')}${s.error ? ` · ${esc(s.error)}` : ''}</small></td></tr>`).join('')}</tbody></table>`;
}

const ROUTE_LABELS = { trunk: 'Trunk injection', cgd: 'CGD DC unit', cascade: 'Cascade to a station' };
const routeWeightValues = () => getRouteWeights() || ROUTE_PORTFOLIO.weights;
const routeShareText = () => { const s = normaliseRouteWeights(routeWeightValues()); return 'Share of each route when all are feasible: ' + ROUTE_MODES.map(m => `${ROUTE_LABELS[m]} ${Math.round(s[m] * 100)}%`).join(' · ') + '. A route that is out of reach or has a negative margin at a site is left out and the rest share its weight.'; };

export function showSettings() {
  const mode = getScoringModel();
  modal(`<h2>Settings and data</h2><p>Saved sites and their scenarios stay in this browser. Nothing is pre-saved or uploaded as a site record.</p>
    <h3>Scoring model</h3>
    <p class="hint">Default is Model 8.4 (Marga workbook). Legacy 7.3l stays selectable and is not auto-migrated from a stored preference. Saved snapshots from a different model version show "Older model — reassess". Export field <code>modelVersion</code> is the version string on the card and brief (<code>8.4</code> or <code>screening-7.3l</code>); Settings store key <code>scoringModel</code> is the radio id.</p>
    <div class="seg" role="radiogroup" aria-label="Scoring model">
      <label><input type="radio" name="scoring-model" value="7.3l" ${mode === '7.3l' ? 'checked' : ''}> ${esc(SCORING_MODELS['7.3l'].label)} (${esc(SCORING_MODELS['7.3l'].version)})</label>
      <label><input type="radio" name="scoring-model" value="8.4" ${mode === '8.4' ? 'checked' : ''}> ${esc(SCORING_MODELS['8.4'].label)} (${esc(SCORING_MODELS['8.4'].version)})</label>
    </div>
    <h4>Route weights (8.4)</h4>
    <p class="hint">GAIL or the CGD entity decides whether a plant is served by trunk injection, a CGD DC unit or cascade to a station, and no probability is published. Model 8.4 values every feasible route together: base margin and offtake credit use these relative weights (equal by default), and the downside uses the worst feasible route. Legacy 7.3l is unaffected.</p>
    <div class="route-weights" id="route-weights">${ROUTE_MODES.map(m => `<label class="inp"><span>${esc(ROUTE_LABELS[m])}</span><input type="number" min="0" step="1" inputmode="numeric" data-route-weight="${m}" value="${routeWeightValues()[m]}"></label>`).join('')}</div>
    <p class="hint" id="route-weight-shares">${routeShareText()}</p><button class="chip" id="route-weights-reset">Reset to equal</button>
    <h3>Data &amp; sources</h3><p class="hint">Live site work uses a two-job queue. Precomputed snapshots and 0.25° grid tiles never block pin evaluation; missing snapshots fall back to library defaults (status <b>estimated</b>). <a href="data/source_catalog.json" target="_blank" rel="noopener">Land, water and industry source catalog</a>.</p>
    <button class="btn-primary" id="refresh-data" ${refreshing ? 'disabled' : ''}>${refreshing ? 'Refreshing…' : 'Refresh GOBARdhan / network data'}</button>
    <button class="chip" id="refresh-site-data">Clear live caches and refresh selected site</button>
    <p class="hint">Pulls the public GOBARdhan locator (plants, IP/SV, GA), GOBARdhan feature layers (${esc(Object.values(GOBARDHAN_FEATURE_TYPES).map(t => t.kind).join(', '))}), and Megha CGD GIS. Failed sources keep last-good data. Concurrency stays at two jobs.</p>
    <p class="hint">Last refresh attempt: ${esc(app.manifest?.last_refresh || 'Not run in this browser')}. Bundled build: ${esc(app.manifest?.built || 'unknown')}.</p>
    <div id="data-manifest-table">${renderDataSourcesHTML(app.manifest)}</div>
    <div id="source-status">${statusHTML()}</div>
    <details><summary>Import an official portal export</summary><p>If the portal blocks server requests, open the <a href="https://gobardhan.gov.in/api/v1/public/locator" target="_blank" rel="noopener">public locator JSON</a> or <a href="https://gobardhan.gov.in/api/v1/public/kvks" target="_blank" rel="noopener">public KVKs JSON</a> in your browser, save it and import it here. The schema is checked before replacing data.</p><input type="file" id="portal-import" accept=".json,application/json"></details>
    <h3>Industry connectors</h3><p>Selected sites automatically query government industrial plots and utilities, with district consent/Udyam lookups. <a href="docs/INDUSTRY_PIPELINES.md" target="_blank" rel="noopener">Pipeline and export guide</a>. Per-source status appears under Industries, residues and buyers.</p><div id="industry-key-status" class="hint">Checking connector access…</div><details><summary>What data.gov.in integration needs</summary><p>Use your personal account API key as <b>DATA_GOV_API_KEY</b> in this Vercel project’s Preview environment, then redeploy. Never put it in VITE_ variables or browser storage.</p><p>Udyam resource: <a href="https://data.gov.in/resource/list-msme-registered-units-under-udyam" target="_blank" rel="noopener">MSME unit list</a> · ID 8b68ae56-84cf-4728-a0a6-1be11028dea7. The connector supplies State and District filters automatically. Mineral-permit resources are unrelated to power-network or MSME coverage.</p><p>Government account access does not automatically provide every department’s private API. Extra datasets need their resource IDs, field schemas, dates and geographic resolution checked before use.</p></details><details><summary>data.gov.in integration check (passcode required)</summary><p class="hint">Tests the server key, authentication, expected columns, dataset update dates and pagination for every registered dataset. The key and records are never returned. An HTTP 200 alone is not counted as working.</p><button class="chip" id="datagov-check">Run integration check</button><div id="datagov-result"></div></details><h3>Research provider</h3><label class="inp"><span>Provider</span><select id="research-provider"><option value="openai">OpenAI web research</option><option value="anthropic">Anthropic web research</option></select></label>
    <div id="key-status" class="hint">Checking server configuration…</div>
    <label class="inp"><span>Unlock manual AI research for 8 hours</span><input id="research-pass" type="password" autocomplete="off"></label><button class="chip" id="save-research-pass">Use passcode</button>
    <p class="hint">API keys belong in the host's server environment: OPENAI_API_KEY, optional OPENAI_RESEARCH_MODEL, ANTHROPIC_API_KEY and RESEARCH_PASSCODE. They are never stored in browser storage or included in a build. After unlocking, research runs only when you click Run. Current, cited, bounded engineering estimates can update calculations; field measurements and confirmations remain separate.</p>`);

  document.querySelectorAll('input[name="scoring-model"]').forEach(el => {
    el.onchange = e => {
      const next = setScoringModel(e.target.value);
      toast(`Scoring model set to ${SCORING_MODELS[next].label} (${SCORING_MODELS[next].version}).`);
    };
  });

  const weightInputs = [...document.querySelectorAll('[data-route-weight]')];
  weightInputs.forEach(el => {
    el.onchange = () => {
      setRouteWeights(Object.fromEntries(weightInputs.map(x => [x.dataset.routeWeight, x.value === '' ? 0 : +x.value])));
      weightInputs.forEach(x => { x.value = routeWeightValues()[x.dataset.routeWeight]; });
      const s = $('#route-weight-shares'); if (s) s.textContent = routeShareText();
    };
  });
  $('#route-weights-reset').onclick = () => {
    setRouteWeights(null);
    weightInputs.forEach(x => { x.value = routeWeightValues()[x.dataset.routeWeight]; });
    const s = $('#route-weight-shares'); if (s) s.textContent = routeShareText();
    toast('Route weights reset to equal.');
  };

  loadManifest().then(m => {
    if (m) {
      app.manifest = { ...(app.manifest || {}), ...m };
      const box = $('#data-manifest-table');
      if (box) box.innerHTML = renderDataSourcesHTML(app.manifest);
    }
  }).catch(() => {});

  $('#datagov-check').onclick = async () => {
    const out = $('#datagov-result'), b = $('#datagov-check'); b.disabled = true; out.innerHTML = '<p class="hint">Checking data.gov.in…</p>';
    try {
      const r = await fetch('api/industries?kind=datagov&refresh=1', { cache: 'no-store' }), d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Check failed');
      out.innerHTML = `<p><b>Key:</b> ${d.configured ? 'configured' : 'not configured'} · <b>Authentication:</b> ${esc(d.auth)} · checked ${esc(d.checkedAt)}</p><p class="hint">${esc(d.message)}</p><table class="cmp mini"><thead><tr><th>Dataset</th><th>Status</th><th>Detail</th></tr></thead><tbody>${d.datasets.map(x => `<tr><th>${esc(x.title || x.id)}<small>${esc(x.resolution || '')}</small></th><td>${esc(x.status)}</td><td><small>${x.error ? esc(x.error) : `${x.total ?? '–'} rows · updated ${esc(x.updatedAt?.slice(0, 10) || 'unknown')} · pagination ${esc(x.pagination || '–')}${x.missingFields?.length ? ' · missing columns: ' + esc(x.missingFields.join(', ')) : ''}`}</small></td></tr>`).join('')}</tbody></table>`;
    } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; } finally { b.disabled = false; }
  };
  $('#research-provider').value = store.get('researchProvider', 'openai');
  $('#research-provider').onchange = e => { store.set('researchProvider', e.target.value); document.dispatchEvent(new CustomEvent('research-provider-changed')); };
  $('#save-research-pass').onclick = async () => { try { await setResearchPass($('#research-pass').value); $('#research-pass').value = ''; toast('Manual AI research unlocked for 8 hours'); } catch (e) { toast(e.message, 6000); } };
  fetch('api/config', { cache: 'no-store' }).then(r => r.json()).then(c => {
    const k = $('#industry-key-status'); if (k) k.textContent = 'Udyam API key: ' + (c.industry?.udyam ? 'configured' : 'required') + '; FSSAI authorised feed: ' + (c.industry?.fssai ? 'configured' : 'not supplied') + '; operator disclosure feed: ' + (c.industry?.disclosures ? 'configured' : 'bundled references only') + '. Public GIS connectors require no API key.';
    const e = $('#key-status'); if (e) e.textContent = `Server configuration: OpenAI ${c.research?.openai ? 'configured' : 'missing key'}; Anthropic ${c.research?.anthropic ? 'configured' : 'missing key'}; research passcode ${c.research?.passcode ? 'configured' : 'missing'}.`;
  }).catch(() => { const e = $('#key-status'); if (e) e.textContent = 'Server configuration unavailable. Start with npm run dev or deploy the API functions.'; });

  $('#refresh-data').onclick = async () => {
    if (refreshing) return; refreshing = true; const b = $('#refresh-data'); b.disabled = true; b.textContent = 'Fetching sources…';
    try {
      const r = await fetch('api/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const s = await r.json(); if (!r.ok) throw new Error(s.error || `HTTP ${r.status}`);
      applyPublicSnapshot(s, { persist: true }); clearLiveCache(); clearIndustryCache(); clearOsmCache(); clearLandCache(); clearEnvCache();
      document.dispatchEvent(new CustomEvent('site-data-refresh'));
      const updated = (s.sources || []).filter(x => x.status === 'updated');
      const failed = (s.sources || []).filter(x => x.status === 'failed');
      const n = updated.length;
      const kvk = updated.find(x => x.id === 'gobardhan-kvks' || x.id === 'gobardhan-kvk');
      const bits = [];
      if (n) bits.push(`${n} source group${n === 1 ? '' : 's'} updated`);
      else bits.push('No sources updated; previous data retained');
      if (kvk?.records != null) bits.push(`${kvk.records} KVKs`);
      if (failed.length) bits.push(`${failed.length} failed`);
      toast(bits.join(' · '), 5500);
      const el = $('#source-status'); if (el) el.innerHTML = statusHTML();
      const tbl = $('#data-manifest-table'); if (tbl) tbl.innerHTML = renderDataSourcesHTML(app.manifest);
    } catch (e) {
      toast(`Refresh failed: ${e.message}. Existing map data retained.`, 7000); const el = $('#source-status'); if (el) el.textContent = e.message;
    } finally {
      refreshing = false; const el = $('#refresh-data'); if (el) { el.disabled = false; el.textContent = 'Refresh GOBARdhan / network data'; }
    }
  };
  $('#refresh-site-data').onclick = () => { clearLiveCache(); clearIndustryCache(); clearOsmCache(); clearLandCache(); clearEnvCache(); document.dispatchEvent(new CustomEvent('site-data-refresh')); toast('Live caches cleared; selected site is reloading.'); };
  $('#portal-import').onchange = async e => {
    try {
      const file = e.target.files[0]; if (!file) return; if (file.size > 15e6) throw new Error('Export exceeds 15 MB');
      const text = await file.text();
      const raw = JSON.parse(text);
      // Locator export (plants/clusters) or public KVK list — classify by schema.
      if (Array.isArray(raw) || Array.isArray(raw?.data)) {
        const k = kvkLayers(raw);
        const s = { layers: { kvks: k.kvks }, refreshed_at: new Date().toISOString(), sources: [{ id: 'gobardhan-kvks', status: 'imported', source_date: k.generatedAt, url: 'https://gobardhan.gov.in/api/v1/public/kvks', records: k.records }] };
        applyPublicSnapshot(s, { persist: true });
        toast(`Imported ${k.records} KVKs from official export.`);
      } else {
        const l = locatorLayers(raw);
        const s = { ...l, layers: { plants: l.plants, ipsv: l.ipsv }, refreshed_at: new Date().toISOString(), sources: [{ id: 'gobardhan', status: 'imported', source_date: l.generatedAt, url: 'https://gobardhan.gov.in/api/v1/public/locator' }] };
        applyPublicSnapshot(s, { persist: true });
        toast('Official locator export validated and loaded.');
      }
      document.dispatchEvent(new CustomEvent('site-data-refresh'));
      $('#source-status').innerHTML = statusHTML();
      const tbl = $('#data-manifest-table'); if (tbl) tbl.innerHTML = renderDataSourcesHTML(app.manifest);
    } catch (err) { toast(err.message, 6000); }
  };
}

export function initSettings() { $('#btn-settings').onclick = showSettings; }

// Load cached public data immediately, then refresh stale snapshots without blocking the map.
export async function refreshOnStart() {
  const last = store.get('publicSnapshot:v2');
  if (last && Date.now() - Date.parse(last.refreshed_at) < 6 * 3600000) return;
  try {
    const r = await fetch('api/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (!r.ok) return;
    const s = await r.json();
    applyPublicSnapshot(s, { persist: s.sources?.some(x => x.status === 'updated') });
    document.dispatchEvent(new CustomEvent('site-data-refresh'));
  } catch { /* Bundled/last good data stays usable. Settings exposes retry. */ }
}
