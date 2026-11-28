# CBG Site Feasibility Engine: build spec (v1.1, 28 Nov 2026)

> Implementation update (29 Nov 2026): current behaviour and limitations are in `IMPLEMENTATION_STATUS.md`. GA residual is display-only; no bundled private sites; corrected Napier storage-loss gross-up uses division by (1 − loss), not multiplication by (1 + loss). This earlier specification remains a roadmap, not a claim that all phases are implemented.

## Decisions and what's already built (read first)

**Decisions (28 Nov 2026):**
- CBG price **₹2,110/mmBtu** (≈ ₹110.5/kg).
- Village setback **1.5 km**.
- Water and power use **general values** until the EPC figures arrive: 10 m³/day per TPD and 0.9 kWh/kg.
- Napier yield default **100 t/acre/yr**.
- Use **free data first**; Google Earth Engine only if more accuracy is needed later.

**Built already** (`src/feasibility.js`, `src/live/*`), shown in every place card for any dropped pin or saved site:
- **Plant setup:** editable TPD, Napier share, yield and t/TPD. Needs (t/day, t/yr, acres, truckloads) recalculate instantly.
- **Land:** live land cover within **10/15/20/25/50 km** from ESA WorldCover 10 m, read in the browser from Planetary Computer (`live/landcover.js`, about 5 s). "Napier-able" land is cropland × 5% + grassland × 30% + shrubland × 20% + bare × 10%, all editable. It shows coverage of the need at each radius and the smallest radius that covers it.
- **Setback check:** nearest OSM village vs 1.5 km (pass/fail), plus built-up acres within 1.5 km from satellite.
- **Power:** load and kVA estimate with an 11 vs 33 kV suggestion, nearest OSM substations and lines with voltage, and the nearest researched substation.
- **Water and soil:** 10-year rainfall and ET0 (Open-Meteo archive), Napier irrigation estimate, soil texture (SoilGrids, which has gaps), nearest mapped rivers, canals and water bodies.
- **Feedstock sources:** researched mills within 100 km with press mud / POME estimates at rated capacity, plus live OSM industries within 25 km, classified by feedstock or load type.
- **Revenue** at the chosen price.

**Data layer:** `data/feasibility/local_sources.csv` now covers both states: 34 sugar mills with working/closed status, 6 oil palm mills, 13 distilleries, 12 dairy plants, 4 substations and 2 irrigation projects. 65 rows are geocoded; 6 still need coordinates.

**Still to build** (the phases below): competition allocation, the mix optimiser, the ₹/kg cost waterfall and risk, crop maps by season, the AI research agent, and cloud-saved sites.


For Cursor (or any coding agent) working in `webapp/`. Read `webapp/README.md` first for the existing app. This spec adds a **site feasibility engine**: click any point in Andhra Pradesh or Telangana, set or let the AI suggest the plant size and feedstocks, and get a full, editable, rescorable feasibility read-out. Sites can be saved and compared.

**Location-agnostic.** No site is the centre of the app. Every metric is computed from the clicked or saved point. The research that started this (three Harivi candidate sites near Madhira) is just three saved sites.

---

## 0. Principles

1. **Every number is editable.** The engine ships defaults (`public/data/feedstock_library.json`) with a source and a confidence for each. The user edits any value in the panel and the score recomputes instantly (client-side). Edited values are stored per saved site.
2. **Cost is the score.** Each factor is converted to ₹ per kg of CBG, so the weights come from the economics. A separate risk rating and hard gates cover what money doesn't capture.
3. **Show provenance.** Every figure carries `{value, unit, source, date, confidence, method}`. The UI shows a small badge: measured, satellite, statistics, AI-found or assumed.
4. **Fast first, deep later.** Layers precomputed per grid cell answer instantly. Live APIs follow in seconds, and the AI research agent streams results in afterwards with citations.
5. **No scraping of land-record portals** (Bhu Bharati, Meebhoomi): link out only. Respect robots.txt and terms of use everywhere.

---

## 1. User flow

1. Click the map → drop pin (existing) → **Feasibility** tab opens in the place card.
2. **Plant setup** (top of the tab):
   - TPD: type a number, or press **Suggest**, which picks the largest TPD the local feedstock, offtake and water can support (§7.3).
   - Feedstocks: tick boxes, or **Suggest**, which uses the optimiser's best mix (§6).
   - Napier yield: default **100 t/acre/yr**, editable.
   - **Advanced** (collapsed): operating days, haul ₹/t-km, safety factor, prices, CBG price.
3. Results fill in progressively. Tier 1 (precomputed) is instant, tier 2 (live APIs) takes about 5 s, and tier 3 (AI agent) runs about 60 s with streamed citations.
4. Editing any value recomputes immediately. A rescored site shows "edited" and keeps a history.
5. **Save site** stores the point, its inputs and the last results. **Compare** shows every saved site side by side, with CSV export. Sites sync to the cloud in Phase 3; until then they're in localStorage with GeoJSON export/import (already built).

---

## 2. Inputs

| Input | Default | Notes |
|---|---|---|
| `tpd` | user or suggested | 1–50 |
| `feedstocks[]` | user or suggested | ids from the library |
| `napier_yield_t_acre_yr` | 100 | user default |
| `operating_days` | 330 | |
| `haul_inr_t_km` | 10 | placeholder, replace with quotes |
| `circuity` | 1.3 | straight-line to road km |
| `safety_factor` | 1.5 | contract supply ÷ need |
| `price_inr_mmbtu` | 2110 | decided; ≈ ₹110.5/kg |
| `radii_km` | [25, 50] | both always reported |
| `own_farming_share` | 0.3 | share of Napier on leased land, the rest contract-farmed |
| `plant_water_m3_day` | 10 × TPD | placeholder until the EPC mass balance |
| `connected_load_kw` | 120 × TPD | placeholder until the EPC figure; sets the 11 kV vs 33 kV need |

---

## 3. Feedstock library

The file is `public/data/feedstock_library.json`, already created with sources. Schema per feedstock:

```ts
type Feedstock = {
  id: string; name: string;
  kind: 'dedicated_crop' | 'crop_residue' | 'point_source' | 'livestock';
  t_per_tpd_cbg: number;              // fresh tonnes per tonne of CBG
  price_inr_per_t: number;            // delivered-to-gate excluding haul, or farm-gate
  months_available: number[];         // 1..12
  storage_loss_pct?: number; moisture_pct?: number; max_share_of_mix: number;
  // crop residues
  crop?: string; residue_to_product_ratio?: number; surplus_fraction?: number; collectable_fraction?: number;
  // point sources
  source_type?: 'sugar_mill' | 'palm_mill' | 'town' | 'distillery' | 'poultry' | 'dairy';
  yield_pct_of_cane?: number; m3_per_t_ffb?: number; pct_of_ffb?: number; free_share?: number;
  // Napier
  yield_t_per_acre_yr?: number; harvest_interval_days?: number;
  // provenance on every numeric field: *_source, *_confidence
};
```

The UI exposes the whole library as an editable table. Editing writes to `localStorage['cbg-atlas:feedstockOverrides']` and, once saved, to the site record.

---

## 4. Supply engine: how much of each feedstock exists near point P

All supply is computed for radius r ∈ {25, 50} km and **by month**.

### 4.1 Crop residues (paddy straw, maize stover, cane trash)

```
area_crop(r, season)  = Σ cells within r: cropland_area × P(crop | cell, season)      // from crop map (§9)
prod(r, season)       = area_crop × yield_t_per_acre(district, crop, season)          // DES / state statistics
residue(r, season)    = prod × RPR
available(r, month)   = residue × surplus_fraction × collectable_fraction, placed in harvest months
```

Phase 1 has no crop raster yet. It spreads the **mandal crop statistics** over cropland pixels from ESA WorldCover in proportion (dasymetric), giving crop area per grid cell.

### 4.2 Point sources (sugar mills, palm oil mills, towns, distilleries, poultry, dairies)

- **Sugar mill:** press mud = `TCD × crushing_days × 3.5%`, available Nov–Apr. The default crushing season is 150 days; the AI agent updates it from news.
- **Palm mill:** FFB per year = `TPH × hours/day × days`. Then POME = `FFB × 0.65 m³` and EFB = `FFB × 21% × free_share`.
- **Town:** organic waste = `population × 0.4 kg × organic share × segregation share`.
- Source: `data/feasibility/local_sources.csv` (seeded, §10) plus whatever the AI agent finds, which the user confirms before it counts.

### 4.3 Livestock (dung, poultry litter)

`animals per mandal (20th/21st Livestock Census) × kg/day × collectable_fraction`, spread over the mandal's area. Phase 1 uses district totals spread by cropland. Phase 2 uses mandal figures.

### 4.4 Napier: potential, not current supply

```
suitable_acres(r) = Σ cells within r with cultivation_score ≥ 60 (§8), excluding high-value double-crop land
napier_potential(r, adoption) = suitable_acres × adoption × yield
adoption scenarios: 2% / 5% / 10% of suitable acres (default 5%)
```

The output is the **acres needed** for the Napier share of the mix, compared with suitable acres within 25 and 50 km. The map shows candidate cells as a heat layer for farmer outreach and leasing.

**Reference: Napier only, 22 t per TPD, 100 t/acre/yr, 330 days, 12% storage loss**

| TPD | Napier per day | Napier per year | Acres needed |
|---|---|---|---|
| 5 | 110 t | 36,300 t | ~407 |
| 10 | 220 t | 72,600 t | ~813 |
| 15 | 330 t | 108,900 t | ~1,220 |
| 20 | 440 t | 145,200 t | ~1,626 |

Formula: `acres = tpd × 22 × days ÷ yield × (1 + loss)`.

---

## 5. Competition

- **Competitors:** every GOBARdhan plant (`public/data/plants.geojson`, 114 in AP/TG) and every CBG/biogas plant the AI agent finds.
- **Each competitor's demand:** `tpd × t_per_tpd(feedstock category)`. Map the portal's categories to the library: AGR RES → paddy straw/agri residue, PRESS MUD → press mud, MUNICIPAL WASTE → MSW, MIXED → 50/50 residue and dung, OTHERS → Napier (assumption; label it).
- **Status weighting:** operational 1.0, under construction 0.7, planned 0.4.
- **Gravity split** of each supply cell or point source s among all plants j within reach (≤ 50 km for residues, ≤ 75 km for point sources), with the user's site included:

```
share_j(s) = (cap_j / d(s,j)^2) / Σ_k (cap_k / d(s,k)^2)
net_available(P) = Σ_s supply(s) × share_P(s)
```

- **Outputs:**
  - net available supply per feedstock and month at 25 and 50 km;
  - competition pressure = competitors' draw ÷ gross supply;
  - map layer: competitor catchment circles plus a "claimed share" heat layer.

---

## 6. Mix optimiser

A linear programme solved in the browser with `javascript-lp-solver` (or `highs` WASM).

```
Variables: x_f,m ≥ 0   tonnes of feedstock f bought in month m (purchased when harvested)
           s_f,m ≥ 0   storage carried into month m+1
Minimise   Σ_f,m x_f,m × (price_f + haul_f × avg_haul_km_f) + Σ storage_cost_f × s_f,m
Subject to
  gas balance:     Σ_f (used_f,m / t_per_tpd_f) = tpd × days_in_month(m) × (330/365)   for every month m
  stock balance:   s_f,m = s_f,m-1 × (1 − loss_f/12) + x_f,m − used_f,m
  availability:    x_f,m ≤ net_available_f,m(r) ÷ safety_factor
  mix limits:      Σ_m used_f,m ≤ max_share_f × Σ_f,m used_f,m
  user locks:      x_f = 0 for unticked feedstocks
```

- **avg_haul_km_f:** the supply-weighted road distance of the cheapest sources needed (take nearest sources first until demand is met, so the effective catchment radius comes out of the solution).
- **Outputs:**
  - tonnes per day of each feedstock;
  - Napier acres;
  - effective catchment radius;
  - monthly supply/demand chart;
  - storage yard size (peak stock ÷ density);
  - delivered feedstock ₹/kg CBG.
- **Infeasible case:** report the binding constraint, e.g. "Not enough feedstock within 50 km in Jul–Sep; add Napier or reduce TPD."

---

## 7. Economics, risk and gates

### 7.1 Levelised cost per kg of CBG (main score)

```
feedstock_inr_kg = optimiser delivered cost ÷ annual CBG kg
capex_inr_kg     = capex_cr_per_tpd(mix) × tpd × 1e7 × CRF(10%, 15y) ÷ annual kg      // capex by mix (library globals)
offtake_inr_kg   = pipeline injection: (distance to tap-off km × ₹/km connection cost) amortised
                   OR trucked compressed gas: ₹5/kg within 50 km (CSE 2026), more beyond
power_inr_kg     = (km to suitable 11/33 kV point × line ₹/km + bay cost) amortised + tariff × kWh/kg
water_inr_kg     = borewell/canal capex amortised + pumping energy
land_inr_kg      = plant land acres × ₹/acre × CRF ÷ annual kg (+ Napier lease if own_farming_share > 0)
LCOE_kg          = Σ above
margin_kg        = cbg_price_inr_kg − LCOE_kg
```

Display: a cost waterfall in ₹/kg plus margin. The comparison sorts by margin.

### 7.2 Risk rating (0–100, shown next to cost)

| Risk | Measure | Weight |
|---|---|---|
| Supply security | share of net available supply needed (≤ 20% low, ≥ 60% high) | 35 |
| Competition pressure | competitors' draw ÷ gross supply | 25 |
| Water stress | block category, depth trend, 10-year rainfall variability | 25 |
| Data confidence | share of the cost built on low-confidence inputs | 15 |

### 7.3 Hard gates (a failure shows red and no score)

- Mandal groundwater **over-exploited** with no canal or surface source.
- Within **1.5 km of a village** (decided). Other setbacks (school, hospital, water body, forest, national highway) are configurable.
- Flood-prone cell or slope above 8%.
- Inside forest or a protected area.

### 7.4 TPD suggestion

Find the largest TPD in steps of 1 such that the optimiser is feasible at the safety factor and the GA's spare intake ≥ TPD (when injecting into city gas) or there's a tap-off within 25 km. Report the limiting factor.

---

## 8. Cultivation score (500 m grid, 0–100), for Napier and contract farming

| Factor | Weight | Data |
|---|---|---|
| Water access | 30 | groundwater depth (CGWB/India-WRIS), block category, canal command (Nagarjuna Sagar left canal, Wyra, Bhaktha Ramadasu, etc.), distance to tanks/rivers (JRC Global Surface Water) |
| Current use (convertibility) | 25 | single-crop rainfed, fallow or scrub scores high; double-crop paddy, chilli, orchard or oil palm scores low (crop map §9) |
| Soil | 20 | texture, depth, pH, drainage (ICAR-NBSS&LUP, or SoilGrids 250 m) |
| Terrain | 10 | slope from Copernicus DEM 30 m |
| Haul distance | 15 | road distance to the site |

Shown as a heat layer within 50 km of the active site.

---

## 9. Data sources and access

| Dataset | Provider | Access | Licence and commercial use | Tier | Refresh |
|---|---|---|---|---|---|
| Land cover 10 m | ESA WorldCover 2021 | Planetary Computer STAC (COG) | CC-BY 4.0 | 1 | static |
| Crop greenness and season | Sentinel-2 L2A | Copernicus Data Space or Planetary Computer STAC | open | 2 (live NDVI at pin), 1 (seasonal classification) | 5-day revisit |
| Near-real-time land use | Dynamic World | Google Earth Engine | GEE commercial plan needed (see the README GEE section) | optional | |
| Crop area and yield by district/mandal | Telangana Agriculture dept season reports; AP Agriculture; DES; ICRISAT district database | PDF/CSV download, parsed into `data/feasibility/` | public | 1 | per season |
| Groundwater levels | CGWB / India-WRIS; TG Groundwater dept monthly bulletins | download | public | 1 | monthly |
| Groundwater block categories | CGWB Dynamic Ground Water Resources (GWRA) 2024 | PDF annexure, parsed | public | 1 | yearly |
| Aquifer maps | CGWB NAQUIM district reports (Khammam report lists Madhira, Bonakal, Yerrupalem, etc.) | PDF | public | 1 | static |
| Rainfall and weather | Open-Meteo (archive and forecast) | REST API, no key | free; commercial plan above limits | 2 | daily |
| Soil | SoilGrids (ISRIC) | REST/WCS | CC-BY 4.0 | 1 | static |
| Elevation and slope | Copernicus DEM GLO-30 | STAC | free | 1 | static |
| Surface water | JRC Global Surface Water | GEE or tiles | CC-BY 4.0 | 1 | static |
| Power lines and substations | OpenStreetMap (Overpass); TGTRANSCO/TGNPDCL orders; AI agent | Overpass via serverless; agent | ODbL | 2 | live |
| Roads, factories, towns | OpenStreetMap | Overpass | ODbL | 2 | live |
| Livestock | 20th Livestock Census (2019); 21st census enumeration ran Oct 2024–Feb 2025 | PDF/CSV | public | 1 | |
| Sugar mills, palm mills, distilleries | Sugar directorate and cane commissioners, NMEO-OP mill lists, company sites; AI agent | seed CSV plus agent | public | 1 + 3 | seasonal |
| CBG competitors | GOBARdhan locator (existing), SATAT news | existing pipeline | public | 1 | monthly |
| Land records | Bhu Bharati (TG), Meebhoomi (AP) | **link out only** | n/a | | |

---

## 10. Seed data already collected (`data/feasibility/`)

- `local_sources.csv`: sugar mills (Madhucon Rajeshwarapuram, KCP Vuyyuru 7,500 TCD, KCP Lakshmipuram, Delta Sugars Hanuman Junction, Nizam Miryalaguda, Nagarjuna Gurazala, Kakatiya Peruvancha), palm oil mills (Godrej Agrovet Khammam 30 TPH, OilFed Aswaraopeta 15 TPH, Appa Rao Peta 30 TPH, OilFed Pedavegi 20 TPH), and power nodes (132 kV Madhira, 220 kV Peddagopathi, the approved 132/33 kV Yerrupalem, 220 kV Aswaraopeta). Coordinates are filled by `npm run geocode` (Nominatim, run from your machine). Operating status and capacities need confirming.
- `district_context.csv`: Khammam livestock (cattle 154,981, buffalo 356,151, poultry ~1.04 M), state groundwater summary (Telangana GWRA-2024: 32 of 620 mandals over-exploited), Khammam's shallow water table (~3.3–3.9 m bgl, Nov–Dec 2024).
- These are reference data for the model, **not** centred on any site: the engine queries them by distance from whatever point is clicked.

---

## 11. Architecture

```
webapp/
  api/                      Vercel serverless functions (Node 20)
    site.ts                 GET ?lat&lon → tier-2 bundle (Overpass power/roads/factories, Open-Meteo, NDVI series)
    agent.ts                POST {lat, lon, radius, tpd, feedstocks} → streams AI research (SSE)
    sites.ts                CRUD for saved sites (Phase 3, Postgres)
  pipeline/                 Python, run locally or in CI; writes public/tiles + public/cells
    build_cells.py          H3 res 8 (~0.74 km²) cells for AP+TG: land cover, cropland, crop-area share, GW depth, block category, soil, slope, livestock density
    crops_from_stats.py     mandal statistics → cell crop shares (dasymetric)
    sentinel_season.py      seasonal NDVI composites → crop/fallow classification (Phase 2)
  public/cells/*.json.gz    cell aggregates split by H3 res-5 parent, loaded on demand around the pin
  public/tiles/*.pmtiles    raster/vector overlays (cultivation score, crop map, GW depth)
  src/feasibility/
    engine.js               supply → competition → optimiser → economics → risk (pure functions, unit-tested)
    optimiser.js            LP wrapper
    ui-feasibility.js       Feasibility tab, editable tables, charts, rescore
    store-sites.js          saved sites (local now, API later)
```

- **Grid:** H3 via `h3-js`. Supply within r = sum over `gridDisk` cells whose centres lie within r.
- **Caching:** results of `site` and `agent` are cached per H3 res-7 cell for 30 days, in Vercel KV / Upstash Redis (`CACHE_URL`). Prompt and response hashes are stored with citations.
- **Environment variables:** `ANTHROPIC_API_KEY`, `CACHE_URL`, optionally `GEE_SERVICE_ACCOUNT_JSON`, and `DATABASE_URL` (Phase 3).
- **Map tiles:** PMTiles served statically from Vercel (MapLibre `pmtiles` protocol).

---

## 12. AI research agent (tier 3)

- **Model:** Claude through the Anthropic API with the **web search** server tool. Check docs.claude.com for the current model id and tool version. Use a Sonnet-class model for cost, with up to 8 searches per run.
- **Prompt:** the task is "for point (lat, lon), radius R, plant TPD T and feedstocks F, find: sugar mills, palm oil mills, distilleries, rice mills, large poultry and dairy farms, CBG or biogas plants (built or announced), 11/33/132 kV substations and new lines, land price indications, groundwater notices, and recent news affecting supply". It must return **only** JSON matching the schema below, with a URL and date for every item.
- **Schema:**
  ```json
  {"items":[{"type":"sugar_mill|palm_mill|distillery|poultry|dairy|cbg_plant|substation|land_price|policy|news",
     "name":"", "lat":null, "lon":null, "place":"", "capacity":"", "unit":"", "status":"",
     "relevance":"", "source_url":"", "source_date":"", "confidence":"high|medium|low"}]}
  ```
- **Post-processing:**
  - geocode `place` when lat/lon is missing;
  - de-duplicate against the seed CSVs;
  - show the items as "AI-found, unconfirmed";
  - an item is used in calculations only after the user confirms it (one click), or immediately if `confidence = high` and the source is an official site.
- **Limits:** cap ₹ cost per run (`MAX_SEARCHES = 8`); never fill forms or log in; never scrape land-record portals.

---

## 13. UI additions

- **Feasibility tab** in the place card: setup block, results summary (margin, cost, risk, gates), feedstock table (gross / competitor draw / net at 25 and 50 km), mix table, monthly chart, Napier acres, water, power, land, and an "AI findings" list with confirm buttons.
- **Editable cells everywhere:** click a number, edit, press Enter, and the score updates instantly. An "Edited" chip appears with a "reset to default" option.
- **New layers:** cultivation score, crop map (by season), groundwater depth, block category, competitor catchments and claimed share, AI-found points, and the Napier candidate cells for the active site.
- **Compare:** add margin ₹/kg, risk, the recommended mix, Napier acres and data confidence. Rows are every saved site; nothing is centred on one location.
- **Report:** export a saved site's feasibility as PDF/Markdown (inputs, results, sources).

---

## 14. Build phases and acceptance tests

| Phase | Scope | Done when |
|---|---|---|
| **1. Engine on existing data** | library UI and edits; supply from district/mandal statistics + seed CSVs + GOBARdhan; competition; optimiser; economics; risk; gates (groundwater block only); TPD and mix suggestion; rescore on edit | Napier-only at 15 TPD and 100 t/acre gives ~1,220 acres; editing yield to 80 rescores in < 200 ms; any point in AP/TG returns a result; unit tests for engine.js pass |
| **2. Satellite and grid** | H3 cell pipeline (WorldCover, SoilGrids, DEM, GW depth); NDVI at pin; seasonal crop/fallow map; cultivation score layer; Overpass power and roads | clicking anywhere shows crop shares, GW depth and nearest 33 kV node; cultivation layer renders within 50 km |
| **3. Live AI and accounts** | `api/agent.ts` with streaming; cache; confirm-to-use workflow; saved sites in Postgres with login; PDF report | agent returns ≥ 5 cited items for a rural AP/TG point in < 90 s; saved sites sync across devices |

---

## 15. Known gaps and assumptions to verify

- **Napier BMP and yield on your soil:** run a lab BMP test on local samples before freezing the design. Published yields are optimistic.
- **Paddy straw surplus in AP/TG:** much of it goes to cattle feed. Run a quick village survey in the target radius.
- **Press mud availability:** confirm each mill's current buyers and contract terms (composting, other CBG projects).
- **POME and EFB:** Godrej burns EFB and fibre as boiler fuel, so POME is the realistic stream and only for a plant next to a mill.
- **CBG price basis:** ₹1,478/mmBtu (MoPNG 2025) vs ₹2,110/mmBtu (GOBARdhan scheme).
- **Setback distances:** confirm TSPCB/APPCB siting norms for CBG plants.
- **Placeholders to replace:** water and power demand from the EPC mass balance; haul cost from local transporters.
