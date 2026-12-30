# CBG Siting Atlas (web app)

**Updated 29 November 2026:** see [current behaviour, setup, refresh workflow and limits](docs/IMPLEMENTATION_STATUS.md). No Harivi sites are bundled. Sites and scenarios are explicitly saved in each visitor’s browser. GA residual is information only; offtake/feedstock weights are equal.


An interactive map of gas buyers, GAIL injection points and registered CBG plants across Andhra Pradesh and Telangana. Pin any point, analyse it and save it as a potential site. The app is not centred on any one location. It is a static site: Vite + MapLibre GL JS, with Vercel API functions for public source lookups and optional server-key research.

## Run it

```bash
cd ~/Desktop/CBG-Gas-Research/webapp
npm install
npm run dev          # http://localhost:5173
```

## Deploy / hosting

| Branch | Host | Notes |
| --- | --- | --- |
| `dev` | https://dev-atlas.perceptiqx.com | Auto-deploys on every push to `dev` (Vercel branch domain) |
| `main` | https://atlas.perceptiqx.com | Production; auto-deploys on merge to `main` |

```bash
npx vercel login     # once
npx vercel           # ad-hoc preview URL
```

Root Directory is `webapp`. `vercel.json` sets the Vite framework, build command and output directory. Do not point daily health at production — use `https://dev-atlas.perceptiqx.com/api/config?health=1&live=1`.

## What it does

| Feature | How |
| --- | --- |
| Base maps | Map, Light, Dark (OpenFreeMap vector tiles), Satellite and Hybrid (Esri imagery), Terrain (OpenTopoMap), and Offline (no tiles) |
| 3D | 3D terrain and hillshade from AWS Terrain Tiles. Toggle in Layers or press `3`. Right-drag or Ctrl-drag to tilt. |
| Search | Every station, IP/SV, plant and site; coordinates (`16.91, 80.40`); and place names through Photon / OpenStreetMap |
| Site analysis | Click empty map to drop a draggable pin. It shows the offtake score, nearest tap-off/CGS/CNG (drawn on the map), the GA intake, and plants within 75 km. |
| IP/SV view | Click an IP/SV to see its 75 km radius, lines to every registered plant inside it, and their TPD |
| Plant view | Shows the IP/SVs within 75 km and a line to the nearest tap-off |
| Filters | Layers panel: facets by operator, stage, status, feedstock, state and network, plus a minimum-TPD slider |
| Opportunity surface | Offtake score on a grid over the current view |
| Candidate sites | Save any point as a site (kept in your browser) and compare all sites side by side, with CSV export |
| Tools | Measure (straight-line), distance rings, right-click menu, Google Maps directions and Street View links |
| Your own data | Drag in a CSV (with lat/lon columns) or a GeoJSON to add a layer, which is kept in your browser |
| Export | Visible, filtered features as CSV or GeoJSON |
| Shareable view | The URL keeps the map position (`#v=zoom/lat/lon`) |

Shortcuts: `/` search · `L` layers · `M` measure · `C` compare · `3` 3D · `Esc` close.

## Project layout

```
webapp/
  index.html              page shell
  vercel.json             Vercel config
  public/data/            GeoJSON served to the app (generated, but committed so Vercel needs no build-time data)
  scripts/build-data.mjs  research data → public/data
  src/
    config/layers.js      ★ LAYER REGISTRY: add or tune layers here
    config/basemaps.js    base map styles (add a keyed provider here)
    main.js               boot, hover, click, keyboard
    mapcore.js            sources, layers, filters, selection, base map, terrain
    analysis.js           offtake score, GA inference, competition, opportunity grid
    panel.js              left place card (details and analysis)
    layers-panel.js       right drawer (base maps, toggles, filters, legends)
    search.js             search box
    tools.js              saved sites, import, export, measure, compare, context menu, help
    lib/                  geo maths, canvas icons, localStorage helper
```

## Updating the data

The app reads GeoJSON from `public/data/`. Regenerate it from the research folder after you change the research data:

```bash
# in the research folder: refresh the research data first if needed
cd ~/Desktop/CBG-Gas-Research/scripts && python3 make_data.py && mv data.json ../data/
# then rebuild the web data
cd ../webapp && npm run data
```

`npm run data` reads `../data/data.json`, `../data/states.json` and `../data/gobardhan/*_aptg.csv`. Set `RESEARCH_DIR=/other/path` to read from somewhere else.

### Napier suitability tiles (Prompt A — data only)

Offline H3 res-8 Napier suitability cells for AP+TG, one JSON per H3 res-5 parent in `public/data/napier/`. Editable thresholds: `src/config/napier-suitability.json`. Rebuild from the repo root:

```bash
python3 -m pip install -r scripts/requirements-napier-grid.txt
python3 scripts/build_napier_grid.py --aoi        # AOI first (pins 30 km + Krishna/NTR/Khammam)
python3 scripts/build_napier_grid.py              # full AP+TG (later batch)
python3 scripts/build_napier_grid.py --spot-checks
python3 scripts/build_napier_grid.py --ndvi-source s2  # optional; default is MODIS MOD13Q1
python3 scripts/build_napier_grid.py --resume     # continue after interrupt
```

See `public/data/napier/BUILD_REPORT.md` for class counts and spot-checks.

## Adding a layer (plug and play)

1. Put `my_layer.geojson` in `public/data/`.
2. Add an entry to `LAYERS` in `src/config/layers.js`:

```js
{
  id: 'biomass', label: 'Napier farms', group: 'Feedstock', file: 'my_layer.geojson',
  geom: 'point', render: 'circle', color: '#7cb342', visible: true,
  labelField: 'name', labelMinzoom: 11, kind: 'Napier farm',
  facets: [{ field: 'village', label: 'Village' }],
  range: { field: 'acres', label: 'Minimum acres', max: 100, step: 5 },
  fields: [['Acres', 'acres'], ['Owner', 'owner']],
  search: ['name', 'village'],
},
```

It gets a toggle, filters, search, hover, a detail card and export automatically. Use `render: 'icon'` with an `icon: p => ({ shape, color, glyph })` function for custom markers. The shapes are `pin`, `circle`, `diamond`, `square` and `hex`. Use `render: 'line'` or `'fill'` for lines and polygons.

To score sites against a new layer, add it in `buildIndex()` / `analyse()` in `src/analysis.js`.

## Scoring and decisions

Full site score (screening-7.2): cost & margin 30% (full economics on the best of cascade, CGD and trunk), gas offtake & route access 25%, feedstock 25%, plant water 12%, power 8%. Missing parts remain unknown; there is no renormalisation. GA residual capacity is displayed but excluded from scores and decisions. Evidence readiness is separate from the numerical screening score; the detailed rules live in `src/sitescore.js`.

The gas-access sub-indicator retains the earlier distance/count heuristic. Entered buyer coverage and delivery costs refine it. It is not a demand measurement or acceptance guarantee.

## Notes and limits

- Data precision differs by source and is shown on every card. Megha points come from operator GIS. BGL and Torrent points are placed by locality. AGP points are town-level. Pipelines are straight segments between official valve points.
- GOBARdhan cluster membership is computed from a 75 km radius. The portal's own membership endpoint needs a login.
- Tile providers are free and key-less; heavy use should move to a keyed provider (MapTiler, Stadia, Mapbox) in `basemaps.js`.
- Saved sites and imported layers live in your browser's localStorage, so they don't sync between devices. To share a layer, put its file in `public/data` and redeploy.

## Feasibility section (live)

Every dropped pin and saved site gets a **Feasibility** section. It covers plant size → Napier tonnage and acres; land cover within 10/15/20/25/50 km (ESA WorldCover via Planetary Computer, live); the 1.5 km village check; power, water, rain and soil; nearby mills and industries; and revenue at ₹2,110/mmBtu. Inputs are editable and the numbers recalculate instantly. Live sources are all free and key-less. OpenStreetMap (Overpass) servers are sometimes busy, so the panel retries automatically.

The full assessment now includes local per-site scenarios, evidence, delivery costs, seasonal supply, farm parcels, separate plant/farm water and economics. Read `docs/IMPLEMENTATION_STATUS.md` for current rules. Detailed monitoring wells remain regional evidence, never bore-depth predictions at the pin.

### Serverless functions (`api/`)

Vercel functions in Web-standard form (`export async function GET/POST(request)`). `npm run dev` serves them too, through the small plugin in `vite.config.js`, and reads `.env.local`.

**Hobby plan hard-cap: at most 12 route files** directly under `api/` (excluding `_lib/`). CI fails if a 13th is added. Health is not a separate function — use `/api/config?health=1` (and `&live=1` for parallel 8 s per-source probes; `api/config.js` has `maxDuration` 60).

| Endpoint | What | Source |
| --- | --- | --- |
| `/api/config` | Research/industry key flags; `?health=1` snapshot ages; `?health=1&live=1` live probes | Local snapshots + bounded handler probes |
| `/api/groundwater?lat&lon&r=50` | Well depths within r km (cleaned; latest, 30-day trend, dry/wet season, same date last year, monthly medians; `dry_est` for single-reading wells), the regional seasonal swing, and the mandal's CGWB category and stage of extraction | CGWB stations from the India-WRIS Ground Water Level API (last 240 days, often months old). Telangana GWD and CGWB 6-hourly telemetry from the National Water Data Portal CKAN datastore (`nwdp.nwic.gov.in`, updated daily; one request per resource with sampled midnight readings, because robots.txt asks for a 10 s crawl delay). AP piezometers from APWRIMS (`apwrims2.0.vassarlabs.com/iot/api/groundwater/lastknown/aggregated`, the public JSON the APWRIMS dashboard uses; latest reading only). Category from the NWIC ArcGIS `GWR2025_CGWB` layer 8 (fallback 2024); if that server is down, the Esri India Living Atlas district summary (a district where every unit is safe ⇒ the mandal is safe). Each source has a 40 s deadline. Runs in Mumbai (`bom1`): WRIS times out from servers outside India |
| `/api/place?lat&lon` | Village, mandal, district | Nominatim |
| `/api/research` (POST) | AI field research: crops, groundwater category, power, mills, land and lease rates, each with a link | Anthropic Messages API + web search. Needs `ANTHROPIC_API_KEY` and `RESEARCH_PASSCODE` (sent as `x-research-passcode`) |
| `/api/landcover?lat&lon` | Land-cover hectares within 5/25/50 km (Esri 10 m, 2025) | Spare; the card uses ESA WorldCover in the browser |
| `/api/osm?lat&lon[&parts=]` | Substations, lines, villages, roads, industries; snapshot-first Geofabrik AP/TG extract, Overpass fallback | `public/data/snapshots/osm_infra_{ap,tg}.geojson.gz` |

Set the secrets with `npx vercel env add ANTHROPIC_API_KEY production` (and `preview`). `ANTHROPIC_MODEL` is optional. Without a key the research button shows a clear error. `vercel.json` holds the per-function time limits and regions.

### Server environment variables

| Variable | Required for | Notes |
| --- | --- | --- |
| `DATA_GOV_API_KEY` | Udyam MSME unit list (`/api/industries` → udyam) | Personal data.gov.in key, **server-side only**. Never `VITE_`-prefix it or put it in browser storage. Without it the connector returns `needs-key`, not a fake inventory. |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | AI field research | Plus `RESEARCH_PASSCODE` |
| `FSSAI_INDUSTRY_FEED_URL` / `INDUSTRY_DISCLOSURES_FEED_URL` | Optional authorised JSON feeds | HTTPS only |

APIIC WFS uses a **pinned GoDaddy certificate chain** for `gisviewer.apiic.in` only (`api/_lib/apiic-ca.js`). If live WFS still fails, the app falls back to `public/data/snapshots/apiic_utilities.json`. OCMMS often blocks Vercel — refresh locally with `node scripts/data/fetchers/ocmms_snapshot.mjs --state "Andhra Pradesh" --district "NTR"` and commit `public/data/snapshots/ocmms.json`. Local map Geofabrik extract: `node scripts/data/fetchers/local_map_geofabrik.mjs` (Overpass remains the live fallback).

## Earlier feasibility specification

The earlier aspirational build spec for feedstock supply, competition, mix optimisation, ₹/kg economics, water, power and the live AI agent is in **`docs/FEASIBILITY_SPEC.md`**. The default feedstock values (with sources) are in `public/data/feedstock_library.json`, and the seed reference data is in `../data/feasibility/`.

```bash
npm run geocode   # fills coordinates for ../data/feasibility/local_sources.csv (run on your machine)
npm run data      # rebuilds public/data, including local_sources.geojson
```

## Google Earth Engine (optional, for crop and land-cover layers)

Earth Engine is free only for noncommercial and research use. A company using it for its own projects needs a **commercial** project. The pay-as-you-go **Limited** plan has no monthly platform fee; you pay per compute hour (about $0.40/EECU-hour). The Basic plan is $500/month. For this app, Earth Engine is only used offline to pre-compute seasonal crop maps, so the Limited plan should cost a few dollars per run.

1. Sign in at console.cloud.google.com with the company Google account and create a project, e.g. `harivi-cbg-atlas`.
2. Add a billing account to the project (Billing → Link a billing account).
3. Go to code.earthengine.google.com, or Earth Engine → Configuration in the Cloud console. Register the project for **commercial use** and choose the **Limited** plan.
4. Enable the **Earth Engine API** for the project (APIs & Services → Enable APIs).
5. For the pipeline: IAM → Service accounts → create `ee-pipeline`, grant the **Earth Engine Resource Writer** role, create a JSON key, and store it as `GEE_SERVICE_ACCOUNT_JSON` (never commit it).
6. Set a budget alert (Billing → Budgets) at, say, $20/month.

Key-free alternatives work for Phase 1 and 2: Sentinel-2 and ESA WorldCover from Microsoft Planetary Computer or Copernicus Data Space.


## Tests and maintainer refresh

```bash
npm test
npm run build
npm run refresh-data -- --locator /absolute/path/to/public-locator.json
```

Model 8.5.1 maintenance:

```bash
# Live calibration: start the app first, or point at a deployed API.
CALIBRATE_BASE_URL=http://localhost:5173 node ../scripts/calibrate-site-score.mjs

# Explicit offline test fixture; never used automatically.
node ../scripts/calibrate-site-score.mjs --fixture

# Mac: save AP/TG IGRS agricultural result pages as <district>.html.
node scripts/data/fetchers/land_values_snapshot.mjs --html-dir ~/Downloads/igrs
```

Live calibration stores a step for every source and rejects the run when more than 20% are estimates/errors. The land fetcher retains labelled mandal priors if a portal is blocked; it does not replace them with a flat ₹30 lakh/acre assumption.

See `server-settings.example` for server-key configuration. Settings reports missing configuration; no secret keys are compiled into the browser.
