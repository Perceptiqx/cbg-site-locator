# AGENTS.md: handoff for any agent continuing this research

Read this first, then `reports/AP_TG_Gas_Network_CBG_Research.md` (full findings), then `README.md` (folder and rebuild commands).


## Current application upgrade (29 Nov 2026)

Read `webapp/docs/IMPLEMENTATION_STATUS.md` before continuing app work. It supersedes earlier scoring and saved-site descriptions below. Public defaults contain no A/B/C candidate sites. Sites/scenarios are explicitly browser-local. Strategic score versions: **`screening-7.3l`** (Settings toggle still labelled under the `7.3k` id) and Model **`8.1b`** (beta phased offtake path). Napier mill price ₹1,100/t in `napier_mill_price`; Cost & margin / Napier scales were re-pegged in 7.3l / 8.1b (`economics_scale`, `procurement_score_scale`) so corridor sites no longer cluster above 75 — use Shortlist rank by base margin, offtake path and top blocker when scores are close. Buyer is always GAIL under a firm Tripartite Agreement (GOBARdhan handbook) credited 100% on every route. Under **8.1**, default economics are **interim cascade → pipeline injection** (about 6–12 months cascade, then no haul), any nearby CGD counts, GA residual is contextual only (`capByGaResidual81` empty), ACP base + sync downside price floor, Excel offtake costing priors in `offtake_costing_81` / `interim_injection_81`. Under **7.3l**, route preference trunk > CGD DC unit > cascade; GA residual (own plus adjacent GAs) still caps CGD and cascade credit (user decision 29 Nov 2026); trunk uncapped. Weights: Cost & margin 30%, Gas offtake & route access 25%, Feedstock 25%, Water 12%, Power 8%. Plant-pin water and farm irrigation are assessed separately. The latest user instruction requires automatic estimates instead of empty/manual engineering inputs: read `webapp/public/docs/ESTIMATION_MODEL.md` for the versioned local groundwater model, explicit planning priors, ranges and AI validation. Base case runs at the full ACP top-line price (no allowances); the 3% quality allowance and 1% buyer-credit allowance apply only in the downside (user, 30 Nov 2026). Napier plant EPC is Rs 5 cr/TPD with land, pre-operative, loan processing and IDC added separately (`project_cost_priors`, user decision 30 Nov 2026). Napier uses the 5.0 spatial procurement/sales model and cannot be scored on gross acres alone. Primary land statistics use dated server-side annual imagery; ESA public S3 is fallback. See `source_catalog.json` for actual live vs restricted provider access. Keep server upstream concurrency at two operations per instance. Client live APIs may run six `siteJob`s at a time; static files never enter that queue. Do not restore manual-input requirements or claim calibrated drilling/power ML accuracy. Settings has source-specific public refresh (**Refresh GOBARdhan / network data**: locator + KVKs + Megha GIS, two-job queue) and OpenAI/Anthropic research configuration status. GOBARdhan map feature types beyond plants/IP-SV (KVK today) register in `webapp/shared/gobardhan-features.js`. While site analysis is open, layer/focus clicks open an inspect card with Close; empty map clicks confirm before leaving. Run `cd webapp && npm test && npm run build`.

### Site analysis speed (P1)

- A slow source must not block the verdict; every live source has a deadline and a fallback.
- Static files (`data/napier/*`, `data/*.json`, `data/snapshots/*`) never go through `siteJob`. Live APIs may run 6 at a time. Groundwater wells use a 12 s deadline and must not hold the site score.
- Show a provisional site score as soon as score inputs are in. Bankable verdict, loan tester and bank pack wait until money inputs are final.

### UI 9.4-S map-mode rules (do not regress)

- **Napier land:** visibility is only `napierLandDesired({ mode, tab, siteToggle })` in `webapp/src/napier-visibility.js`. Never persist `_napierLand` in `store` / localStorage. Never `setNapierLandVisible(true)` from async callbacks based on a stale `app.visible._napierLand` — call `applyNapierLandVisibility`. Toggle resets when the analysed pin changes.
- **Legend:** floating `.map-mode-legend` only at ≥1024px; below 1024px use collapsible `#panel-map-legend` inside the panel/sheet.
- **Cascade reach:** draw the dashed ring at `CASCADE_PRIORS_90.maxOneWayKm` (do not change the prior value); legend labels “Cascade delivery search reach ≈ N km” and “Napier procurement radius R km”.
- **Honest smoke:** `.github/workflows/ui94-smoke.yml` must resolve the preview from `deployment_status` / PR-head SHA (fail after 15 min), require `VERCEL_AUTOMATION_BYPASS_SECRET`, and must not use `BRANCH_ALIAS` or a branch-name `if` gate. `e2e/smoke.spec.js` / `entry-paths.spec.js`: real clicks only; no `?site=` fallback; no synthetic CustomEvents / forced DOM; do not filter console 5xx.

## 1. Who and what

- **Client:** Yeswanth Malladi (Hyderabad). Prefers direct, brief, structured, actionable output.
- **Project:** Harivi Agro / Harivi BioEnergy compressed biogas (CBG) plant near **Madhira** (Khammam district, Telangana), 12–20 TPD (12 TPD registered; Gruner Renewable Energy has quoted 15 TPD).
- **Feedstock:** Napier grass; also pursuing POME/EFB from Godrej Agrovet's Konijerla oil-palm mill.
- **GOBARdhan registration:** P-HAPL-TS-0001, "Harivi BioEnergy", 12 TPD, planned, Dendukuru (16.912078, 80.40102), GA 9.68.
- **Firm siting rules (client-stated):**
  - nearest village >1.5 km
  - near the GAIL/PIL trunk or the Megha CGD pipeline for injection
  - near Megha/OMC offtake points
  - about 1,000 irrigated acres for Napier within 15 km
  - within 30–40 km of Madhira unless there's a strong reason
- **Client priorities:** a 100% firm offtake guarantee plus pipeline injection soon. Open to a GAIL cluster with nearby plants.
- **Current top-3 lands:**
  - A: Dendukuru family land, TG (15 acres).
  - B: Penuganchiprolu land, AP, about 1.5 km from PIL MLV-7 (client) / 1.9 km (village centroid).
  - C: Sri Harini Textiles land, Tirumalagiri, AP. The location is assumed to be Tirumalagiri in Jaggayyapeta mandal; confirm with the client.

## 2. State of findings (28 Nov 2026)

- **Ranking (offtake only):** B 67 > C 60 > A 35.
- **Key constraint:** spare CBG intake was 5.38 TPD in Khammam GA 9.68 (site A) against 13.92 TPD in Krishna GA 5.06 (sites B and C) on 28 Nov 2026. Portal refresh 1 Dec 2026: residual **10.75 TPD** in 9.68 and **27.83 TPD** in 5.06 (both MEDIUM). Under Model 8.1 residual is contextual only for scoring.
- **Price:** ₹2,110/MMBtu administered (GOBARdhan) against ₹1,478/MMBtu on GAIL's synchro page. Unresolved.
- **Capital aid:** ₹1.25 cr/TPD (cap ₹30 cr), per the guidelines as reported.
- **State subsidy:** AP ICE Policy gives 20% capital subsidy plus SGST and electricity-duty reimbursement. No published Telangana CBG terms.
- **Pipeline route:** PIL passes south of Madhira via MLV-6 (Gudem Madhavaram, 16.78565, 80.47829) and MLV-7 (Penuganchiprolu, 16.88711, 80.24327). Megha's Kodad CGS sits at MLV-8 (17.01704, 79.99149).
- **Gaps:** open questions and next steps are listed in the report's last section.

## 3. Data (all under `data/`)

| File | Rows | What | Precision |
| --- | --- | --- | --- |
| `stations_ap_tg.csv` | 670 | Every mapped point. Types: CGS, mother station, CNG op/WIP, GAIL IP/SV, registered plant, candidate site | Column `location_precision` |
| `data.json`, `states.json` | — | Map input (generated) and AP/TG/neighbour boundaries (Highcharts, OSM-based) | — |
| `gobardhan/gobardhan_plants_aptg.csv` | 114 | GOBARdhan-registered plants in AP+TG with nearest tap-off | Portal coordinates |
| `gobardhan/gobardhan_clusters_aptg.csv` | 123 | GAIL IP/SV points in or serving AP+TG; tap-off flag; plants/TPD within 75 km | Portal coordinates |
| `gobardhan/gobardhan_cluster_plant_links_aptg.csv` | 960 | IP/SV-to-plant pairs within 75 km | Computed (haversine) |
| `gobardhan/gobardhan_ga_capacity_aptg.csv` | 20 | GA CBG intake, committed and residual TPD | Portal |
| `gobardhan/*_india.csv` | 1,388 / 1,168 / 312 | All-India versions | Portal |
| `gobardhan/gobardhan_locator_raw.json` | — | Raw portal response, generated 2026-11-28T16:10 IST | — |
| `gobardhan/browser_export/` | — | First browser-built CSV versions (fewer columns); superseded, kept for audit | — |

**Station data sources (station lists, mostly not machine-readable beyond these):**
- **Megha GIS:** `https://mcgdplgis.com/server/rest/services/MeghaGas_Stations_for_Public_View/MapServer`. Layers 0 = CNG, 1 = mother, 2 = LCNG, 3 = CGS, 4 = CGS-cum-MS. Query with `?where=ga_name='cgd_krishna'&outFields=ro_name,ro_type,status,district_name,latitude,longitude&f=json`. Codes 1 and 2 in `ro_type` are undocumented; we read them as online and daughter-booster stations.
- **BGL:** `engage.bglgas.com/FrontPage.aspx?pid=2` (Hyderabad), `pid=3` (Vijayawada), `pid=4` (Kakinada).
- **Torrent:** `torrentgas.com/User/Info/BusinessAreas`. The `#galocation` select returns addresses only; we placed stations by village with Nominatim.
- **MNGL:** `mngl.in/cng/cylinders-filling-stations`. The Nizamabad option has Google Maps pins.
- **GOBARdhan:** `https://gobardhan.gov.in/api/v1/public/locator` (public; open it in a browser). The cluster-detail endpoint `/api/v1/cluster/injection-points` needs a login. Do not try to bypass it.
- **Not obtainable so far:**
  - IndianOil CGD stations: locator.iocl.com tags every pump as "CNG".
  - Godavari Gas: website offline.
  - AGP exact stations: its locator is a JS widget; towns come from press releases.
  - OpenStreetMap Overpass: blocked from this environment.

## 4. Code (all under `scripts/`)

- `make_data.py`: holds the station lists and candidate sites. Reads `data/gobardhan/*.csv` and writes `data.json` (run from `scripts/`, then move it to `data/`).
- `build_page.py`: injects Leaflet, boundaries and data into `template.html` and writes `map/cbg_siting_map.html` (offline, single file).
- `template.html`: the map UI. It provides:
  - layers, an operator filter and search
  - 15/30/40 km Madhira rings
  - the three-site comparison (with GA residual intake)
  - an opportunity surface
  - click-to-test site check
  - Scoring lives in `metrics()`.
- `gobardhan_extract.py`: rebuilds all GOBARdhan CSVs from the raw JSON.

Rebuild:

```
cd ~/Desktop/CBG-Gas-Research/scripts && python3 make_data.py && mv data.json ../data/ && cd .. && python3 scripts/build_page.py
```

The published copy of the map is the claude.ai artifact `67b38d9a-5cbf-4dc7-bb09-08c70676726d`. The editable Claude doc is artifact `39112a1b-616e-4fcc-a442-741bed62efb5`.

## 4b. Web app (`webapp/`): the main interactive map going forward

`webapp/` is a Vite + MapLibre GL JS static site, ready to deploy on Vercel. It has vector and satellite base maps, 3D terrain, search, filters, site analysis, saved candidate sites, a compare table, import/export and measuring. `map/cbg_siting_map.html` stays as the offline single-file version.

- Data: `webapp/public/data/*.geojson`, generated from `data/` by `cd webapp && npm run data` (`scripts/build-data.mjs`). Re-run it after any change to `data/`, then redeploy.
- Add a layer: drop a GeoJSON in `webapp/public/data/` and add an entry to `LAYERS` in `webapp/src/config/layers.js`. Toggles, filters, search, card and export follow automatically.
- Scoring logic: `webapp/src/analysis.js`, using the same weights as the offline map.
- Run: `cd webapp && npm install && npm run dev`. Deploy: `npx vercel --prod`.
- `webapp/README.md` has the full developer guide.
- **Live site card:** `src/feasibility.js` shows the verdict and Site score (`src/sitescore.js`: offtake, Napier land, water, power, with siting and GA-intake caps; `decide()` gives the verdict, confidence and checklist), the radius focus on the map (`src/sitemap.js`), groundwater (`/api/groundwater`: CGWB and Telangana GWD telemetry from the National Water Data Portal, APWRIMS piezometers for AP, CGWB wells from India-WRIS, and the mandal's official CGWB 2025 category; NWIC's category server is intermittent, so a district-level fallback exists). Pins get their GA from the district once `/api/place` answers (`gaFromPlace` in `src/analysis.js`), because the coarse state outlines mislabel border points and AI field research (`src/fieldresearch.js` → `/api/research`, Claude + web search, passcode-gated). Serverless functions live in `webapp/api/`; endpoints, env vars and regions are listed in `webapp/README.md`.
- **Feasibility engine (next build):** `webapp/docs/FEASIBILITY_SPEC.md` is the Cursor-ready spec. Defaults are in `webapp/public/data/feedstock_library.json` and seed reference data is in `data/feasibility/`. The app is location-agnostic: any pinned point can be analysed and saved, and nothing is measured from Madhira.


## 4c. Pushing (hosting CPU is limited)

- Run `npm test`, `npm run lint` and the relevant Playwright specs locally first (`npx playwright test` builds and serves the app itself; leave `PREVIEW_URL` unset).
- Push at most once per finished task. Do not push to see whether CI passes.
- Do not point the browser suite at a Vercel URL. The live checks run in CI, only on a PR labelled `ready-for-review`.
- In `webapp/api/`, a complete answer must be cacheable for the query the app really sends. `test/ci-cpu-budget.test.js` checks this.

## 5. Conventions

- Coordinates are WGS84 decimal degrees. Distances are straight-line haversine km.
- **TPD** = tonnes of CBG per day. **GA** = PNGRB geographical area, IDs like 5.06 or 9.68. **IP/SV** = GAIL-listed injection point or sectionalising valve.
- Keep `location_precision` honest: operator GIS > operator map pin > village centroid > town.
- Cite sources for every new figure. Flag inferences as inferences.

## 6. Suggested next research

1. Napier feedstock: irrigated area within 15 km of sites B and C. Use canal command areas and Bhoomi/Dharani records.
2. Village buffer check (1.5 km) for each candidate, using OSM settlements.
3. Re-run the opportunity surface with official IP/SVs, and list partner plants for a GAIL cluster at MLV-7 (≥20 TPD).
4. DPR inputs: GOBARdhan revenue at ₹2,110/MMBtu against ₹1,478/MMBtu; capital aid stacking (central ₹1.25 cr/TPD plus AP 20%).
5. Confirm the Sri Harini Textiles land location and get survey coordinates for all three lands.
