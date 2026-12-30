# Site feasibility upgrade — 29 November 2026

Implemented in the existing Vite / MapLibre / Vercel application. No accounts or server-side site database were added.

## Model 9.1.1 — fleet capex in total build + bankability fix-it lines — 12 December 2026

- **Total build** = plant + pipeline connection + route-engine cascade fleet (trucks + cascades) for the selected route. When `routeCost` sizes a fleet (including ₹0 on pure trunk), the generic `cascadeCapexCrAt15Tpd` / `cascadeFillCapexCr` fill is not added. Loan, equity and loan cover follow `fundedCapitalCr`.
- **`bankability.fixes[]`** (also on `investmentCase`): when bad-year cover fails, each lever alone — extra equity (₹ cr), loan tenor (years), debt-service reserve (months), bad-year margin needed (₹/kg). Empty when cover already passes.
- Version bump **9.1 → 9.1.1**. No UI redesign.

## Model 9.1 — one route for score and money — 12 December 2026

Branch `cursor/model-9.1-route-money-8a07` → base **`dev`** (after #28). No UI redesign. Do not merge until asked.

| § | Change |
| --- | --- |
| 1 | **Money per route**: `economics()` via shared `routeCost` lines for trunk / cgd / cascade / `blend-<pipe>-k<n>`. Fixes blend→trunk money fallback and cascade = trunk money |
| 2 | **One cost model**: `logistics/route-costs.js` shared by route engine and economics; CI asserts money − route-engine margin is a route-independent constant |
| 3 | **Route selector**: `I.route = 'best' \| route id`; score, money, cash flow, loan cover, IRR use the selected route; `'best'` = highest annual surplus, within 2% prefer pipeline |
| 4 | **`evaluateSite.routes[]`**: eligible pure modes + chosen — id, label, kg/day, cost/gas pts, site score, margin, bad-year margin, surplus, total build, loan covers, certainty, flips-if |
| 5 | **Golden table**: per pin best / trunk-only / cascade-only; Pin A best = trunk+9 stations |

**Tests:** `webapp/test/model91-route-money.test.js` + golden audit table; suite green. Version labels **9.1**.

## Model 9.0.2 — farmland pins + building setback — 12 December 2026

Branch `cursor/model-9.0-audit-tests-db7b` (PR #24) on `dev`. Accuracy only; do not merge until asked.

| § | Change |
| --- | --- |
| 1 | **Pins**: cropland (class 40) 3–8 km from each town centre, ≥500 m from buildings/residential, ≤2 km paved road; keep Kolleru; add `Guntur_centre` setback fail |
| 2 | **Setback**: dwelling = OSM `building=*` + `landuse=residential` + Google Open Buildings (conf ≥ 0.75); fail &lt;300 m; place node alone &lt;300 m → amber (`settlement marker nearby - check on the ground`) |
| 3 | **Fixtures**: re-record with Open Buildings neighbourhood tiles; 8.9 before + 9.0.2 after; CI requires ≥10 gate-passing pins |
| 4 | **PR body**: before/after, chosen coords, setback source per pin |

**Tests:** `webapp/test/model90-audit.test.js`; suite green.

## Model 9.0.1 — real golden set — 12 December 2026

Branch `cursor/model-9.0-audit-tests-db7b` (PR #24) on `dev`. Accuracy only; do not merge until asked.

| § | Change |
| --- | --- |
| 1 | **Pins**: 15 real audit coordinates in `webapp/tests/golden/pins.json` (synthetic ROAD/C/Wyra/etc. removed) |
| 2 | **Fixtures**: `npm run golden:record` → `webapp/test/golden/fixtures/<id>.json` from live APIs + public offtake layers; CI replays fixtures only |
| 3 | **Before**: `before-snapshot.json` from Model 8.9 @ `24fc360` replaying the same fixtures (not relabelled 9.0) |
| 4 | **CI table**: score, margin, verdict, route, runner-up + ₹/kg gap, cascade stations/trucks, power source, water match; Kolleru must fail land-use |
| 5 | **Route**: fixed capital+site on full output when placeable &lt; 1; runner-up + `route flips if` (uptake 500 kg/day; compression pay ₹0) |
| 6 | **Water**: annexure unmatched printed; mandal alias table; UI `Safe (not listed - verify)` for defaults |
| 7 | **TG power**: `data/power/tgtransco_seed.csv` filled (132/220 kV) and rebuilt into substations catalog |

**Tests:** `webapp/test/model90-audit.test.js`; suite green.

## Model 9.0 Part 3 — audit fixes + golden CI — 12 December 2026

Branch `cursor/model-9.0-audit-tests-db7b` stacked on Part 2 (`cursor/model-9.0-power-water-db7b` / #22). Accuracy only.

| § | Change |
| --- | --- |
| 7 | **Road access**: OSM trunk/primary/secondary/tertiary **and** paved district roads (`unclassified`/`residential`/`road` + paved surface). Pin A (state highway) must pass |
| 8 | **Setback**: CPCB March 2022 fail line — 300 m dwelling, 100 m well/water course. 1.5 km is advisory only |
| 9 | **Bankability**: base debt cover ≥ 1.3 **and** bad-year cover ≥ 1.0; combined stress informational only |
| 10 | **Verdict = band**: &lt;40 Not recommended · 40–59 Possible but weak · 60–79 Feasible with conditions · 80+ Strong; any failed gate → Not feasible |
| 11 | **Loading**: no score/band/verdict until sources finish; show `Checking sources n/N` |
| 12 | **One digestate mass balance** (wet t/day, solids, liquid m³/day, recycled m³/day) feeds fertiliser, LFOM land and water make-up |
| 13 | **Gas price**: base ACP ₹98/kg; Money scenario **GAIL scheme price** ≈ ₹69/kg (₹1,478/MMBtu × 0.04645). Compression/transport flagged **confirm in writing** |
| 14 | **Golden CI**: `webapp/tests/golden/pins.json` (15 pins); prints score/margin/verdict/route/power+water; Spearman ≥ 0.6; resolution ≥ 90%; verdict must match band |

**Tests:** `webapp/test/model90-audit.test.js`; suite green.

## Model 9.0 Part 2 — power + water data — 12 December 2026

Branch `cursor/model-9.0-power-water-db7b` stacked on Part 1 (`cursor/model-9.0-route-engine-db7b` / #21). Accuracy only.

| § | Change |
| --- | --- |
| 5 | **Power catalog** (`scripts/build_substations.js` → `data/substations_ap_tg.geojson`): APIIC APTRANSCO/DISCOM → curated TG TRANSCO/DISCOM CSV (geocode, drop &gt;3 km from village) → OSM `power=substation` (voltage from name or `unknown voltage`). Nearest ≥33 kV by road (×1.35); connection = km×₹/km + bay (`unverified`). Nothing ≤15 km road or only unknown-voltage → **Power unknown**, score min–max (never mid 50), **block Strong**. Target: ≥14/15 golden pins resolved |
| 6 | **Water** (`scripts/build_gw_category.js` → `data/gw_category_ap_tg.json` + `mandals_ap_tg.geojson`): CGWB GWRA-2025 category per mandal (PIP). Trend = Theil–Sen on pre-monsoon (Apr–Jun) wells ≤10 km, ≥5 years; else trend unknown and weight → category. Need-vs-source after digestate recycle; borewell if Safe/Semi-critical else canal/river ≤2 km + permission to-do. Score 12 pts: category 50% / trend 30% / need-vs-source 20%. Target: category on all 15 golden pins |

**Tests:** `webapp/test/model90-power-water.test.js`; suite green. Goldens refreshed for catalog connection distances.

## Model 9.0 Part 1 — route engine / offtake / running cost — 11 December 2026

Branch `cursor/model-9.0-route-engine-db7b` → base **`dev`** (after #20 @ `24fc360`). Accuracy only; no UI redesign. Parts 2–3 follow.

| § | Change |
| --- | --- |
| 1 | **Cascade logistics** (`src/logistics/cascade.js`): live fleet/cascades/GAIL slabs for the pin. Replaces 1.5+0.08×km hire. Priors editable + `unverified` until quoted. Stations: `data/cgd_stations.json` + `public/data/cgd_stations.json`. Sanity: 15×1,000 kg/day @ 40 km ≈ ₹6.9/kg gross; @ 80 km ≈ ₹11/kg |
| 2 | **Pipeline** (`src/logistics/pipeline.js`): spur+skid CRF, O&M, GAIL tie-in pay, ready year (default 1). Route-specific compression kWh/kg at pin tariff |
| 3 | **Route engine** (`src/logistics/route-engine.js`): A pipeline alone · B cascade alone if 100% absorbed · C blend pipeline + nearest k stations. Winner = highest annual net margin ₹ cr/yr; tie within 2% → pipeline. Phasing when ready year >1 |
| 4 | **Offtake 25 pts**: certainty of selling all output. Pipeline confirmed entry = 1.0; cascade share = 0.8. Score = 25 × Σ(share × certainty). Gate amber &lt;100% placeable, red &lt;60% (on offtake part) |
| 5 | **Running cost 30 pts**: single net all-in ₹/kg on chosen route (delivery net of GAIL + power + feedstock + capital + site works). Separate delivery/power ₹/kg factors removed |

**Tests:** `webapp/test/model90-cascade.test.js`, `model90-route.test.js`; suite green. Version labels **9.0**.

## Model 8.9 — LFOM land + competition 100 km — 11 December 2026

Branch `cursor/model-8.9-score-factors-db7b` → base **`dev`** (after #18 / #19 @ `48cd5c0`). Spec: Project store `docs/model-8.9-spec.md`. Scope: two feedstock score factors only.

| § | Change |
| --- | --- |
| A | LFOM mass balance (biogas density CH₄/CO₂, wet digestate, solid 3.2 kg/kg, recycle share default 0.5) → ICAR land need 2.5 m³/ha/yr → share of cultivated land at 25/50 km. Factor **Liquid manure land** 15%; other Napier sub-weights ×0.85. Scale ≤10%→100, ≥60%→0. Napier card tile + Workings table + SITE to-do when Watch/Problem |
| B | Competition to **100 km**: demand = TPD × 28.6 × days × status × Napier feed-overlap × (1−km/100). `ownProjectIds` default `P-HAPL-TS-0001` + per-row toggle. Replaces 0.5 prior when registry loaded. Competition scale 0%→100, ≥50%→0. Napier card tile + Everything-we-checked / Workings table |

**Goldens:** A / Shaligouraram / Kadiri / Korutla; `lfomShare25` on Pin A in `golden.json`. Suite: `webapp/test/model89-factors.test.js` + existing golden suite.

## Model 8.7.1 — cash flow only — 11 December 2026

Branch `cursor/model-8.7.1-cashflow-3d97` → base **`dev`** (after #14 / Model 8.7). Spec: Project store `docs/model-8.7.1-spec.md`. Scoring / estimation unchanged from 8.7 except version labels.

| § | Change |
| --- | --- |
| 1 | Line opex escalation via `cashflow.escalation{}`: labour/admin 5%/yr; Napier, power, chemicals, repairs, water 3%/yr (replaces flat 5% on all opex) |
| 2 | Gas price flat ACP to **2036-03-31** (COD Apr 2028), then **+3%/yr** (`priceEscalationAfterAcpPct`, `acpFixedUntil`, `codAssumed`) |
| 3 | No IRR root / solver floor (≈ −70%) → **"Negative (equity not recovered)"** via `formatIrr()` |
| 4 | Investment case shows **Year-3 CFADS ₹x cr vs debt service ₹y cr** |
| 5 | Golden IRR / post-tax IRR / min DSCR retargeted; PR body carries 8.7 → 8.7.1 table |

**Goldens:** same four pins; suite `webapp/test/model87-golden.test.js` + `model871-cashflow.test.js` + `golden.json`.

## Model 8.7 — owner decisions + logic/data/display — 10 December 2026

Branch `fix/model-8.7` → base **`dev`** @ `6c02a57` (model 8.6). Spec: Project store `docs/model-8.7-spec.md`. Do not invent data; unknown → **unverified**, keep prior default.

| § | Change |
| --- | --- |
| 1 | Tap-off ≤20 km road → **trunk from COD** (full capacity). Interim cascade, cascade depth factor, tap status capacity checks, `interimDays`, `pipelineDelayMonths`, dual lead-time variants removed. Cascade only when tap >20 km |
| 2 | **Land value = 0** in capex, Site works, banner and score. Land-use gates (water/forest/built-up) kept |
| 3 | Fixed **`NAPIER_T_PER_T_CBG = 28.6`** (38 kg CBG/t digester, 8% silage). Methane/silage UI removed |
| 4 | **EPC = 5.3 cr × TPD** linear (79.5 cr @ 15 TPD); machinery inside EPC; repairs 2.5% of EPC |
| 5 | Central aid: 1.25 cr/TPD + 50% machinery (cap 0.75 cr/TPD), project cap 30 cr. **Deduct before recovery**; single receipt **COD+12** with bridge interest. No “financing only” |
| 6 | One **`fomNetInrPerKg()`** for Location-cost and margin (3.2 kg FOM/kg, 50% sold, ₹2,500−400, disposal ₹150) |
| 7 | Base includes sales **3%** + credit **1%**. Downside = tornado individuals + one bad-year line. RSS / `shockScale` / pipeline-delay deleted |
| 8 | State incentive: **AP only**, toggle default ON (“AP Industrial Policy, to be confirmed”). **TG = 0** |
| 9 | Power: `energyRs = kWh / PF(0.95) × tariff`. TG HT-I(A) 11 kV **7.65 ₹/kVAh** verified; AP energy **unverified** planning rate + demand ₹475. Contract min(130 kVA/TPD, 1,500) on 11 kV |
| 10 | TG substations: same power-tile path as AP; golden tests fail loud if TG pin has no SS |
| 11 | Roads: “pending” only when tile genuinely missing |
| 12 | Built-up / habitation **&lt;0.5 km** or residential → **review**, never pass |
| 13–18 | Why = positives only; Watch-outs for negatives; no “payback after capital”; IRR labelled pre-tax + post-tax (25.17%); opex +5%/yr; y1/y2 util 70/85 then 90; stress DSCR &lt;1 → Feasible with conditions; hide routes &gt;150 km; competition uses `competingSupplyPct` |
| 19 | `public/data/calibration.json` from 0.1° AP+TG grid (≥200 pins); `site_score_scales` refreshed with minSpan |

**Unverified (kept, labelled):** AP HT energy ₹/kVAh (demand verified); GAIL compression/transport payments under ACP; AP Industrial Policy incentive terms.

**Goldens:** A (16.883371, 80.249547), Shaligouraram, Kadiri (NOT FEASIBLE / water), Korutla (land-use review). Suite: `webapp/test/model87-golden.test.js` + `golden.json`.

## Model 8.6 — Overture, WRIS water, tiled snapshots, routing — 9–10 December 2026

Branch `cursor/model-8.6-overture-wris-9e59` → base **`dev`** (PR #11 merged @ `b214f64`). Suite: **502** tests green. No masking: every value records source + step; missing widens range.

| § | Change |
| --- | --- |
| 1 | `snapshots/tiles/{power,water,roads}/{x}_{y}.json.gz` + index; `api/_lib/tiles.js` async LRU (+ static fetch + SSO bypass); osm NFT includes tiles (~38 MB); monoliths deleted |
| 2 | Overture DuckDB extract → **places** (industry/settlement filter, minimal fields) + **habitation 100 m grid** clipped to AP+TG polygons; **no overture_roads** (OSM roads stay); setback = nearest cell ≥10 buildings; industry 250 m dedupe; weekly Action commits every 10 chunks |
| 3 | Power tiles + voltage inference (estimate + DISCOM); APIIC AP live; TG Mac scaffold; `gati_shakti {enabled:false,layers:[]}` |
| 4 | WRIS canals harvested in Action with retry/backoff into dated water tiles (never live at request); OSM fallback when WRIS unreachable |
| 5 | Routing ORS → OSRM → ×1.35; HeiGIT `api.heigit.org`; batch matrix; 30 d cache; show `routingEngine` |
| 6 | Health batches of 4, 8 s, **hard-stop 40 s**; completed + `timed out`; live always HTTP 200 |
| 7 | Nine-pin DoD table below (deployed preview, cache-busted) |

### Tile budget (git + NFT)

| Layer | Tiles | Size |
| --- | --- | --- |
| habitation | 445 | 20 MB |
| places | 397 | 2.2 MB |
| roads (OSM) | 959 | 7.1 MB |
| water | 991 | 5.2 MB |
| power | 875 | 3.6 MB |
| **total** | — | **~38 MB** (<60 MB target) |

Overture extract: release `2026-11-18.0`, scope `aptg-polygon`, **43 chunks processed / 29 skipped** (outside AP+TG). Largest function includeFiles set: `api/osm.js` tiles ≈ **38 MB** (≪250 MB).

### Nine-pin DoD — DEPLOYED preview (cache-busted) — 10 Dec 2026, Asia/Calcutta

Preview: `cbg-siting-atlas-jif5c32da-perceptiqx.vercel.app` (deployment `dpl_HzWC4DZfXJuRggnvgE6K21D7Y5Zy` @ `d854264`). All layers step **S** = snapshot/tile; habitation Overture; `routingEngine=ORS`; `/api/osm` <3 s; live health HTTP 200 in 40.8 s.

| Pin | Lat, Lon | Power step / ms | Places step / ms | Roads step / ms | Industry step / ms | Water step / ms | Habit n / step | Routes engine / km / ms | OSM ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A | 16.883371, 80.249547 | S / 55 | S (overture) / 69 | S / 19 | S (overture) / 69 | S / 27 | 200 / S | **ORS** / 2.01 / 580 | 1014 |
| Khammam | 17.30, 80.20 | S / 3 | S (overture) / 68 | S / 3 | S (overture) / 68 | S / 4 | 200 / S | **ORS** / 56.04 / 191 | 602 |
| Tiruvuru | 17.05, 80.55 | S / 3 | S (overture) / 27 | S / 3 | S (overture) / 27 | S / 4 | 200 / S | **ORS** / 52.48 / 209 | 391 |
| Suryapet | 17.14, 79.62 | S / 3 | S (overture) / 20 | S / 1 | S (overture) / 20 | S / 5 | 200 / S | **ORS** / 80.96 / 188 | 232 |
| Kondapalli | 16.62, 80.52 | S / 3 | S (overture) / 36 | S / 24 | S (overture) / 36 | S / 5 | 200 / S | **ORS** / 54.84 / 196 | 473 |
| Kolleru | 16.62, 81.20 | S / 2 | S (overture) / 57 | S / 3 | S (overture) / 57 | S / 2 | 200 / S | **ORS** / 147.17 / 190 | 519 |
| Anantapur | 14.68, 77.60 | S / 3 | S (overture) / 151 | S / 3 | S (overture) / 151 | S / 6 | 200 / S | **ORS** / 7.99 / 468 | 430 |
| Adilabad | 19.67, 78.53 | S / 3 | S (overture) / 28 | S / 2 | S (overture) / 28 | S / 3 | 200 / S | **ORS** / 6.59 / 214 | 264 |
| Guntur | 16.30, 80.45 | S / 5 | S (overture) / 96 | S / 16 | S (overture) / 96 | S / 10 | 200 / S | **ORS** / 92.79 / 259 | 861 |

Pass: every pin power/places/water/roads/industry from tiles (none live); habitation from Overture; `routingEngine=ORS`; `/api/osm` <3 s; `/api/config?health=1&live=1` → 200 in ≤45 s.

### Remaining (non-blocking)
1. **India-WRIS canals** — Action retries with backoff; API timed out from harvest host → OSM canal tiles tagged for command/FOM remain the request-time source.
2. **TG Mac power harvest** — run `node webapp/scripts/data/fetchers/tg_power_mac.mjs --in …` on Mac.

## Model 8.5.2 live-data fixes — 9 December 2026

Branch `cursor/model-852-live-data-e4c0`. Suite: **468** tests green. Base `dev` @ `498006d`. Remote `cursor/delivery-path-basis-route-9abe` deleted (PR #5 superseded by #10).

**Preview (Hobby fix):** Ready — https://cbg-siting-atlas-git-cursor-model-852-f23e0e-techcitta-projects.vercel.app (deployment `7NeVuRZoGu2AVPswXgQWDkhgs29g`, 12 serverless routes). Health is `/api/config?health=1[&live=1]` (no `api/health.js`).

| § | Change |
| --- | --- |
| 1 | Weekly Geofabrik AP+TG → `snapshots/osm_infra_{ap,tg}.geojson.gz` (+ meta `.json`); `/api/osm` snapshot-first, Overpass fallback; `power=plant` excluded from nearest substation |
| 2 | OSM power/water/roads never ✗ when extract exists; local probes &lt; 3 s from snapshot |
| 3 | Soil 0 / no-data → null → regional estimate, soil factor 1.0; never pH 0 |
| 4 | Flood HAND-v3 ignores OSM reservoir/basin and JRC seasonal (no outflow) beyond 500 m as drain |
| 5 | Health via `/api/config?health=1` (+ `&live=1`); `config` `maxDuration` 60; parallel 8 s/source; Hobby ≤12 routes (no `api/health.js`) |
| 6 | Edge: 5 TPD ≤ 15 TPD on negative margin; no-outlets &lt; outlets (regional cascade); API error ≡ empty |
| 7 | Amber card label `Land price: estimate (mandal prior)` until Mac IGRS |

### Six-pin per-source probe — 9 Dec 2026 IST

**Source of values:** local Node handlers in this cloud agent (same code as preview). **Not** re-fetched from the deployed preview URL — that host returns Vercel Authentication SSO `302` to anonymous HTTP (`vercel curl` / MCP auth declined). Preview itself is **Ready** after the Hobby-cap fix.

| Pin | Lat, Lon | OSM P/W/R | OSM ms | SS w/ V | Soil pH | Flood gate | HAND / occ | Drain | Impound skip | Land | GW | Routes | APIIC |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A MLV-7 | 16.883371, 80.249547 | ✓/✓/✓ snap | 984 | 3 (220 kV @ 12.4 km) | 6.7 live | **pass** | 10.7 / 0% | dem | 27 | estimate | error 8s | error 8s | live |
| Khammam | 17.30, 80.20 | ✓/✓/✓ snap | 143 | 6 (400 kV @ 8.0 km) | 6.7 live | **pass** | 12.5 / 0% | water | 0 | estimate | error 8s | error 8s | live |
| Tiruvuru | 17.05, 80.55 | ✓/✓/✓ snap | 163 | 4 (220 kV @ 16.6 km) | 6.7 live | **review** (DEM-only HAND 3.9 m; tank not drain) | 3.9 / 0% | dem | 153 | estimate | error 8s | error 8s | live |
| Suryapet | 17.14, 79.62 | ✓/✓/✓ snap | 131 | 5 (132 kV @ 3.0 km) | null → estimate | **review** (max500 11%) | 12.7 / 0% | dem | 915 | estimate | error 8s | error 8s | live |
| Kondapalli | 16.62, 80.52 | ✓/✓/✓ snap | 245 | 9 (220 kV @ 3.3 km) | 6.1 live | **pass** | 179.9 / 0% | dem | 0 | estimate | error 8s | error 8s | live |
| Kolleru | 16.62, 81.20 | ✓/✓/✓ snap | 129 | 5 (220 kV @ 9.4 km) | null → estimate | **fail** | 0.5 / 28% | water | 4074 | estimate | error 8s | error 8s | live |

Pin summary: Suryapet + Khammam each ≥1 voltage-tagged substation from extract; OSM parts never ✗; Tiruvuru no longer drains on the ~2 km tank (DEM-only review); Kolleru still fails on wetland occurrence; soil nulls estimate (never pH 0); land still mandal-prior estimate (amber).

## Model 8.5.1 hardening — 9 December 2026

Branch `cursor/model-8.5-pin-score-fa90` (PR #10). Suite: **460** tests green. Hardening before merge to `dev`.

| § | Change |
| --- | --- |
| 1 | Single model 8.5; force-migrate 7.3k/7.3l/8.1–8.4; remove injection_point_status / leadExtra; dead MODEL_81–84 gone |
| 2 | Missing → regional estimate; `CAN'T DECIDE YET` when decisive coverage/offtake/margin lack live/snapshot; API error ≡ empty |
| 3 | Location-cost scales by TPD band ≤8 / 8–20 / >20 with minSpan floors |
| 4 | `/api/config?health=1&live=1` probes GW/landcover/OSM/routes/soil/flood/APIIC; calibrate live-first, `--fixture` only for synthetic |
| 5 | Land values: 14 mandal-median **estimate** records × road factor (never flat ₹30 lakh); Mac IGRS harvest still required for `step: live` |
| 6 | `test/model85-edge.test.js` — API fail, TPD boundary, TG, gates, legacy migrate |
| 7 | Evidence table below |

### Live / probe evidence (15 TPD) — 9 Dec 2026 IST

Cloud DoD fixtures + `land_values` estimate medians. Deployed preview live pins still recommended after Vercel preview is warm. Health `?live=1` structured (timeouts → `step: error/estimate` without crash).

| Pin | Lat, Lon | Score | Verdict | Inj km | Napier × | Water m | Land ₹ lakh/acre | Land step | Road km | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A MLV-7 | 16.883371, 80.249547 | 89 | WITH CONDITIONS | 0.8 | 3.14 | 9.5 | ~26 (NTR median × road factor) | **estimate** | 0.5 | Flood review → auto platform |
| B Khammam far | 17.05, 80.15 | 42 | WITH CONDITIONS | 22 | 1.05 | 16 | ~Khammam median × factor | **estimate** | 0.5 | GA 9.68 tight |
| C NTR dry | 16.75, 80.55 | 33 | NOT FEASIBLE | 35 | 0.65 | 30 | NTR median × factor | **estimate** | 0.5 | Coverage &lt;1×; deep GW |
| TG Khammam | 17.12, 80.05 | 37 | NOT FEASIBLE | 22 | 0.94 | 16 | Khammam median × factor | **estimate** | 0.5 | TG plantState; Napier &lt;1× |
| ROAD far | 16.90, 80.30 | 83 | WITH CONDITIONS | 5 | 2.29 | 9.5 | NTR × 0.9–1.0 factor | **estimate** | 3.8 | roadAccess:review |

Estimate rows marked because `land_values.json` is still mandal **priors** (sampleCount 0) pending Mac AP/TG IGRS harvest. Napier/GW landcover steps on fixtures are synthetic `live` in CI; production preview should re-fill `fetchedAt` from `/api/groundwater` and `/api/landcover`.

### Mac blockers
1. Run `node webapp/scripts/data/fetchers/land_values_snapshot.mjs` on Mac against AP IGRS (NTR, Krishna, Eluru, Guntur) and TG IGRS (Khammam, Suryapet); commit dated snapshot with `step: live` and `sampleCount > 0`.
2. Refresh OCMMS if portal HTML export available.
3. Warm PR preview and paste real `fetchedAt`/HTTP rows into this table.

`land_values` **records = 14** (estimate). PR ready for review on scoring/hardening; **not** merge-ready for land-price live accuracy until Mac harvest.

## Model 8.5 pin-driven site score — 8 December 2026

Branch `cursor/model-8.5-pin-score-fa90` stacked on PR #7 (`cursor/model-8.4-marga` @ `f710d16`). Suite: **445** tests green (later 8.5.1 raises count). Default model **8.5**. ₹/kg costs only in Location cost; offtake / feedstock / water / power measure access or reliability. No silent gaps: live → cache ≤30d → dated snapshot → regional estimate.

| Section | Summary |
| --- | --- |
| 0 Ground rules | `assessmentField` provenance shape; `site_score_weights` / `site_score_scales` / gates in library |
| 1 Score parts | Location cost 30 (5 ₹/kg) · Offtake 25 (4 factors) · Feedstock 25 · Water 12 · Power 8 |
| 2 Checks | Land-use + road-access gates; auto flood platform capex on review |
| 3 Data / health | `GET /api/config?health=1` (Hobby 12-API cap); GH Action `site-score-health.yml`; Mac land_values scaffold |
| 4 Calibration | `scripts/calibrate-site-score.mjs` 41 pins → p10/p90; pin A score **85**, **top decile** (percentile 1.0) |
| 5 Verdict UI | 8.4.1 FEASIBLE rules; dual payback (cash / after capital); Why this site; What changed |
| 6–7 DoD | `test/model85-dod.test.js` A/B/C + drag; evidence below |

### Scores / verdicts (synthetic DoD fixtures, 15 TPD) — 2026-12-08 IST

| Pin | Lat, Lon | Score | Verdict | Loc / Off / Feed / Wat / Pwr | Inj km | Napier × | Base / down ₹/kg | Payback cash / after capital | Gates |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A (MLV-7) | 16.883371, 80.249547 | **86** | WITH CONDITIONS | 90 / 90 / 81 / 67 / 99 | 0.8 | 3.14× | 20.99 / −1.46 | 4.6 yr / 9.7 yr | flood:review; road:pass; landUse/setback:pending |
| B (Khammam far) | 17.05, 80.15 | **32** | WITH CONDITIONS | 17 / 38 / 30 / 50 / 50 | 22 | 1.05× | 11.24 / −11.61 | 6.1 yr / 20.3 yr | flood:pass; road:pass |
| C (NTR dry) | 16.75, 80.55 | **32** | NOT FEASIBLE | 22 / 31 / 25 / 42 / 79 | 35 | 0.65× | 5.57 / −24.09 | 7.0 yr / 35.5 yr | Napier <1×; road:pending |

Drag A ≈+2 km (tap 0.8→2.9 km, crop frac 0.55→0.35): injection km and Location-cost / offtake parts move; `previousAssessment` feeds What changed.

### Parameter evidence (DoD)

| Parameter | A | B | C | Source step (CI) | Unit test | Live probe | Drag | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Delivered feedstock ₹/kg | Location cost factor | ↑ cost | ↑ cost | estimate (library mill price + haul) | model85-score / assessment-field | synthetic DoD | yes (land frac) | pass (live GW/land APIs need deploy) |
| Delivery gross ₹/kg | low (near IP) | high | high | model + network snapshot | model85-score | synthetic | yes (tap km) | pass |
| Power ₹/kg | low | mid | mid | tariff prior + route km | model85-score | synthetic | yes (SS km) | pass |
| Site works ₹/kg | platform on flood review | lower | lower | estimate + auto platform | model85-gates | synthetic | yes | pass |
| FOM credit ₹/kg | high (cropland) | lower | lower | cropland share prior | calibration | synthetic | yes | pass |
| Injection distance | 0.8 km | 22 km | 35 km | GOBARdhan / network snapshot | model85-score | health pins A/B/C | yes | pass |
| Route feasible / headroom / interim | trunk OK; GA 5.06 | cascade; GA 9.68 tight | cascade far | snapshot | model85-score | synthetic | yes | pass |
| Napier coverage / irrigation / yield / haul / competition | 3.14× safe | ~1× semi-crit | 0.65× deep GW | land estimate + GW | model85-score / dod | synthetic | yes | pass |
| Plant water (8.3) | ~9.5 m | ~16 m | ~30 m | GW cache/estimate | inherited 8.3 tests | `/api/groundwater` on deploy | yes | pass (cloud: fixture) |
| Power route km + voltage | 1.2 km / 33 kV | 6 km | 6 km | APIIC snapshot + OSM | model85-score | health power step | yes | pass |
| Land-use / road gates | pending / pass | pending / pass | pending / pending | ESA/OSM estimate | model85-gates | synthetic | yes | pass |
| Flood + auto platform | review → platform | pass | pass | HAND / occurrence | model85-gates | synthetic | — | pass |
| `/api/config?health=1` | A/B/C listed | — | — | snapshots | model85-health | healthReport ok=true | — | pass (warn: gobardhan/cgd ~8d) |

### 8.4 → 8.4.1 at pin A (historical, carried into 8.5)

- **Trunk / basis margin ₹26.02 → ₹21.40:** 8.4.1 applies the Marga operating stack on the interim life-share basis (cascade then pipeline; `interimDays/(days×years)`; planned +6 mo lead removed). Corridor print that previously sat near ₹26/kg trunk settles at ~₹21.40/kg interim / ~₹22 trunk on the MLV-7 fixture. 8.5 re-probe: trunk ≈ ₹21.65/kg, interim ≈ ₹20.99/kg.
- **Napier 4.9× → 3.2×:** `f710d16` switched the feasibility gate to **screening** coverage (`available ÷ need`), not a gross/sourced acres ratio that overstated surplus. 8.5 DoD fixture ≈ **3.14×** at A (same screening path).

### Calibration

41 synthetic pins (NTR / Krishna / Khammam @ 15 TPD) via `scripts/calibrate-site-score.mjs --write`. Score p10=36, p90=83. **Pin A = 85, top decile (percentile 1.0).**

### Health

`healthReport()` ok=true. Critical snapshots present. Warn: `gobardhan`, `cgd_stations` ~8.1d old (still within 30d). `land_values` scaffold snapshot dated 2026-12-08 (0 records) — **Mac must re-run** `webapp/scripts/data/fetchers/land_values_snapshot.mjs` and OCMMS harvest to replace placeholders with live rows.

### Mac-only / cloud gaps (not blocking score path)

| Item | Gap | Mitigation in 8.5 |
| --- | --- | --- |
| `land_values` live harvest | Portal scrape blocked in cloud | Scaffold + dated empty snapshot; score uses `project_cost_priors.landLakhPerAcre` estimate |
| OCMMS refresh | Same | Existing `ocmms.json` placeholder; health optional path |
| Live `/api/groundwater` / landcover at A/B/C | Needs deployed preview + egress | Fixture + health pin parameter notes; unit/drag covered in CI |

## Model 8.4.1 hotfix — 8 December 2026

Branch `cursor/model-8.4-marga-93b5` (PR #7). Suite: **415** tests green. Feasibility study framing: assume injection when in reach; status is a check, not a score penalty; plain-language FEASIBLE / WITH CONDITIONS / NOT FEASIBLE.

| Item | Change |
| --- | --- |
| Interim | `interimDays/(days×years)`; share-weighted compression; cashflow cascade then pipeline |
| Offtake | Distance only when injection in reach (no status ×); else cascade depth only |
| Downside scale | `[0.15, −0.10]`; sync-cap recalibration note removed |
| Verdict | FEASIBLE / WITH CONDITIONS / NOT FEASIBLE + Why / Conditions / Next checks / key numbers |
| Card / brief | Injection `km · status to confirm`; nearest-well dry depth; hide Your plan when = basis; workbook kWh/kg; no Napier-yield sensitivity |

### Validation re-run (synthetic fixture; 15 TPD near MLV-7)

Both pins: **Feasible with conditions** · offtake **100** (injection distance only) · interim f **0.0501** (9 mo lead / 15 yr; planned +6 removed) · interim margin within ₹1/kg of trunk · gates setback pass · flood review · Napier **3.2×** · water **9.2 m** · injection **status to confirm**.

| Pin | Score | Why (top) | Conditions to close | Key numbers |
| --- | --- | --- | --- | --- |
| 16.883371, 80.249547 | 69 | GAIL 0.8 km; Napier 3.2×; profit ₹21/kg | Flood HFL + ~₹80 lakh platform if needed; downside −₹0.97/kg | Inv ₹89.7 cr · base/down ₹21.40/−0.97 · yearly ₹9.5 cr · payback 9.4 yr |
| 16.884223, 80.248457 | 69 | GAIL 0.6 km; Napier 3.2×; profit ₹21/kg | Flood HFL + ~₹80 lakh platform if needed; downside −₹0.94/kg | Inv ₹89.6 cr · base/down ₹21.43/−0.94 · yearly ₹9.5 cr · payback 9.4 yr |

**Routes (₹/kg margin):** cascade 23.92 · trunk ~22.0 · interim ~21.4 · cgd 16.00. **Next checks:** PIL/GAIL tap-off confirmation, EPC quote, Napier farmer agreements, DISCOM letter, land title. Unit check: lead 15 mo / 15 yr → f ≈ 0.083.

## Model 8.4 Marga workbook — 8 December 2026

Branch `cursor/model-8.4-marga` off `cursor/model-8.3-review-d834` (PR #6 tip). Default scoring model **8.4** (`8.1`/`8.2`/`8.3` alias). Suite: **407** tests green; `npm run build` green. Workbook binary not in-repo (`docs/reference/15_TPD_Napier_CBG___Financial_Model.MISSING.txt`); Phase A goldens use spec numbers (Napier 26.21 kg/kg, ₹1,049/t, cash ≈ ₹61.90/kg).

| Phase | SHA | Summary |
| --- | --- | --- |
| A / A2 | `1f194ec` | `marga_15tpd` priors; operating costs; TPD scale (kVA, staff, admin, cascade capex, EPC) |
| Goldens | `9abce57` | `test/finmodel-marga.test.js` workbook targets |
| B | `51cdb0a` | Site-varying score factors; official-only flood FAIL; FOM → strengths; first-screen metrics |
| C | `ab58e5e` | GW Ready status; APIIC cert pin + snapshot; OCMMS/local-map snapshots; `DATA_GOV_API_KEY` docs |

### Validation (synthetic live fixture; pins near MLV-7) — pre-8.4.1

Differences vs workbook cash ₹61.90/kg are **site inputs only**: planned injection (×0.7), long cascade weighted km (~90–95 km on the fixture outlet ladder), delivered Napier ~₹1,000/t (corridor land), util 90% / Napier 29.4 kg/kg.

| Pin · TPD | Score | Verdict | Gates | Base / down ₹/kg | Cash ₹/kg | Inj km · status | Cascade km | Napier × | ₹/t | Water m | Substation km |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 16.884223, 80.248457 · 15 | 61 | Margin sensitive to downside | setback:pass; flood:review | 21.62 / −6.32 | 56.82 | 0.64 · planned | 93.6 | 2.63× | 1002 | 7.5 | 1.1 |
| same · 10 | 59 | Margin sensitive to downside | setback:pass; flood:review | 16.76 / −11.44 | 58.49 | 0.64 · planned | 90.3 | 3.95× | 984 | 7.5 | 1.1 |
| same · 20 | 61 | Margin sensitive to downside | setback:pass; flood:review | 23.91 / −3.80 | 56.42 | 0.64 · planned | 95.2 | 1.98× | 1027 | 7.5 | 1.1 |
| 16.883361, 80.250260 · 15 | 61 | Margin sensitive to downside | setback:pass; flood:review | 21.62 / −6.32 | 56.82 | 0.85 · planned | 93.6 | 2.63× | 1002 | 7.5 | 1.1 |

Flood **review** = estimated/observed polygon nearby (“Reported flooding nearby (unverified)”); not an official FAIL. FOM net income listed under strengths. Groundwater fixture with stations + no errors → **Ready**. APIIC / OCMMS / local map → **snapshot (2026-12-08)**.

## Model 8.3 review pack — 8 December 2026

Branch `feature/model-8.3-review` off `dev` tip `89938c6`. Default scoring model is **8.3**; stored `7.3k` stays on legacy **7.3l** (banner to switch); `8.1`/`8.2` alias to 8.3. Offtake weights, Napier procurement criteria, HAND-v2 metric and GAIL price stack values unchanged. Suite: **396** tests green; `npm run build` green.

| Phase | SHA | Summary |
| --- | --- | --- |
| 1 Default 8.3 | `455ef05` | `DEFAULT_SCORING_MODEL=8.3`; 7.3l naming; legacy banner; `modelVersion` on card/brief/export |
| 2 Basis route | `d596351` | Single `basisInputs` / `basisEconomics` for KPI, brief, sensitivity, investment, kVA |
| 3 Bankability | `724a4de` | COD moratorium 12 mo, DSRA 6 mo, stress alias, card Investment case line |
| 4 Realistic base | `bbef0b0` | 88% util, Napier 25 t/t, Upside scenario, economics_scale re-peg |
| 5 Flood evidence | `db7552e` | Observed NRSC/APSAC extents, waterHandFailKm, mitigation capex |
| 6 Habitation | `07e39bd` | `habitation_setback` library; building→residential→place; review under judgement km |
| 7 Cascade | `629d3e5` | Per-outlet transport pay always; synchro eligibility; concentration; UC plants |
| 8 Injection status | `7f856b5` | Access × 1.0/0.85/0.7/0.7; planned +6 lead months |
| 9 FOM revenue | `04bdaab` | Solids recovery + MDA net income; FOM sales line; fomZero clears it |
| 10 Brief polish | `e16e3ad` | Readable sources; unresolved power band; Investment + gate evidence sections |
| Fallbacks | `caa9ac0` | Offline habitation/flood fallbacks for evaluateSite |

### Validation (synthetic + unit; reference 16.883361, 80.250260, 15 TPD)

1. **Reference on default 8.3** (fixture with planned MLV-7, habitation 1.2 km place, water-HAND 0.1 m / drain 1.78 km, cascade plants with coords):  
   - Money on card/brief/JSON uses **interim/trunk basis** (plan secondary when it differs).  
   - Setback → **review** (1.2 km < 1.5 judgement; regulatory null).  
   - Flood → **fail** when pin sits in observed extent (Munneru/NRSC layer via `attachObservedFlood`); else review for water-HAND at 1–2 km; with **mitigation** → review (mitigated).  
   - Util 88%, Napier 25 t/t; equity IRR **~71%** (materially below the old 77% at 100%/22).  
   - Stress post-ramp DSCR on this fixture **~0.9–1.1** (fomZero now removes modelled FOM income; bankable false until lender terms / FOM verified). Phase 3’s ~1.5 figure was pre–FOM revenue.  
   - Ladder shows competitors (3 on fixture); transport pay > 0 when volume is beyond 50 km road (fixture ~₹1.9/kg; live outlet mix may sit nearer ₹1.0/kg).  
   - Injection status **planned** → access ×0.7, lead **15** months (9+6).
2. **PIL-7 pin 16.880874, 80.254175**: Napier coverage and ₹/t match the reference within ~0.01% at the same radius (~500 m apart) — no bug.
3. **Flood controls**: occurrence 15% / water-HAND near drain → **fail**; dry HAND 9 m → **pass**.
4. **Cascade-only**: eligibility flags on rows; buyer concentration note when one operator >80%.
5. **Brief**: Investment case + Evidence that triggered gates; Sources and dates as readable lines (no raw JSON); Power **Unresolved (planning 5–95)** when status unknown.

**Library constants added/extended:** `operating_base`, `upside_scenario`, cashflow `moratoriumMonthsFromCod`/`dsraMonths`/`stress`, `flood_gate.waterHandFailKm`, `flood_mitigation`, `habitation_setback`, `gail_synchro_cgd`, `injection_point_status`, `fom_market` (moisture/solids/price/MDA/processing).

**Coordination:** Phase 2 supersedes Delivery path PR #5 basis-route UI; open that PR only if still needed for non-overlapping map/path chrome.

## GOBARdhan KVKs + map analysis UX — 8 December 2026

**KVKs.** Public endpoint `https://gobardhan.gov.in/api/v1/public/kvks` (524 records). New map layer `kvks` (kind “Krishi Vigyan Kendra”), theme master **KVKs**, state/host/link filters. Extensible registry in `shared/gobardhan-features.js` so future portal feature types become layers the same way. Bundled GeoJSON from `data/gobardhan/gobardhan_kvks_*.csv`; extract via `scripts/gobardhan_extract.py` when `gobardhan_kvks_raw.json` is present.

**Refresh.** Settings button labelled **Refresh GOBARdhan / network data** pulls locator + KVKs + Megha GIS under the existing two-job queue. Source status lists `gobardhan-kvks` separately. Import accepts locator JSON or the public KVK list.

**Map UX while analysis is open.** Clicking focus points or data-layer icons opens the inspect card with details and **Close** (Esc closes the card first; site stays pinned). Empty map click opens **Leave this site analysis?** with Save site for comparison / Analyse new location / Cancel — analysis is never dropped silently. Minimize and catchment radius behaviour unchanged.

## Model 8.2 fix pack — 8 December 2026

Integrated onto `dev` with KVK/map UX. Active scoring model bumped to **8.2** (screening stays `screening-7.3l` / Settings id `7.3k`). Legacy Settings/`store` value `8.1` normalises to 8.2. Offtake part scoring, Napier maths and 7.3l procurement re-peg retained; 8.2 adds gross delivery scoring and offtake feasibility rules.

| Phase | Commit | Summary |
| --- | --- | --- |
| 1 Flood HAND v2 | `69f9c0f` | 3×3 pin elev, DEM 5th-pct beyond 150 m, DEM-only HAND → review not fail, cache `hand-v2` |
| 2 basisRoute | `8a45c6a` | Chip/strip/constraints/decide use score-basis economics; Your plan secondary; model **8.2** |
| 3 Delivery gross | `dfa1f08` | Score gross cost-to-serve on `deliveryGross` [0,10]; route table gross/pay/net/margins |
| 4 Cascade competition | `9c86d3e` | Share outlet absorption with GOBARdhan plants; 15/25/50/75 km ladder |
| 5 Trunk rules | `7a67541` | TPD>10 standalone; ≤10 needs cluster; optional `trunkStandaloneAid` |
| 6 Overpass JSON | `60fa9a9` | Non-JSON → `provider_busy` + next mirror; livestock/industry timeout 25 s |

### Validation (synthetic + unit; pin 16.880874, 80.254175)

1. **PIL-7 / 15 TPD (7.3k, plan=cascade, DEM-only flood HAND 0)**  
   - After Phase 1: `drainSource=dem`, `drainDistanceKm≈0.15–0.45` (no longer self-pixel 0); gate **review**, not fail.  
   - Verdict **amber** (was red Constraint to resolve from flood fail). Title on this fixture: *Margin sensitive to downside* (flood+digestate material); feedstock shortfall wording appears when supply constraint binds.  
   - Chip/strip: **Trunk injection**; secondary *Your plan: Cascade*; Cost & margin lifted vs net-of-pay scoring.  
   - Under 8.2: `trunkFeasibility` → **standalone**.
2. **True-flood control** (pin occurrence 15% or water-HAND 1.5 m): gate **fail** — unchanged.
3. **Clear dry upland** (HAND 9 m, occurrence 0): gate **pass** — unchanged.
4. **Cascade-only** (no tap-off in reach, 8.2): `cascadePlan.ladder` present with competition — e.g. 15/25/50/75 km rows with stations, free capacity, share covered.
5. **Tests:** `npm test` and `npm run build` on the integration branch.

**Changed snapshot / expectation notes**
- Flood fallback test (70+x grid): no longer asserts HAND===10 (percentile drain, not min).
- Model rollout: version string **8.2**; Settings radio `8.2`; legacy `8.1` normalises to 8.2; `MODEL_81_VERSION` aliases to `8.2`.
- Livestock Overpass query expects `[timeout:25]` (was 5).
- Library keeps 7.3l Cost & margin / Napier scales and adds `deliveryGross`, `cascade_competition`, HAND v2 drain fields, and trunk standalone priors.

## screening-7.3l / 8.1b → 8.2: score discrimination — 3 December 2026

**Problem.** After full ACP top-line price, ₹5 cr/TPD EPC and ₹1,100/t Napier, ordinary irrigated / trunk-adjacent corridor sites still compressed into the mid–high 70s/80s, so absolute scores stopped ranking shortlisted pins.

**Re-peg (library).** `economics_scale`: margin 50%→12% of price, downside 20%→−18%, delivery −₹8→+₹2/kg (legacy net), feedstock ₹18→38/kg, power ₹5→14, capital ₹16→38; Model 8.2 adds `deliveryGross` [0,10]. `procurement_score_scale`: coverageScale 2.0, affordability 18%→32% of gas price, logistics zero at 32 road km. Napier book walk-away share tracks 32%.

**Versions.** `SCORE_MODEL_VERSION` / `ESTIMATION_VERSION` = `screening-7.3l`; active 8.x version = `8.2` (`MODEL_81_VERSION` alias). Saved older snapshots show “Older model — reassess”. Settings toggle ids stay `7.3k` | `8.2` (7.3k label shows 7.3l).

**Shortlist.** Compare opens with a decision table ranked by base margin then score: rank, score, delta vs lead, offtake path, base/downside margin, top blocker. Full metric table stays under a details fold.

**Summary.** When score ≥75 and the planning band is narrow, the decision brief tells the user to rank by margin, path and next actions — not a 2–3 point score gap. When the user’s plan route differs from the score-basis route, a secondary “Your plan” line appears.

**Spread check (synthetic).** Good ~67–70, mid ~54–55, weak <40, poor lower; Cost & margin on a good site sits high-50s rather than ~90. Tests: `test/model73l-scale.test.js`.

## Model 8.1: phased offtake (cascade → injection) and Excel costing — 3 December 2026

Under `8.1 (beta)` only; `7.3k` / `7.3l` defaults are unchanged for non-8.1 paths.

- **Commercial path.** Default score basis is **interim**: cascade to any nearby CGD from COD for about 6–12 months (mid 9, `interim_injection_81`), then pipeline injection with no haul. Spur laying (₹1 Cr/km steel), injection skid (₹2.5 Cr), compression pay (₹8 cascade / ₹2 pipe) and firm offtake credit drive cost. Lay duration is not scored as a risk. Priors from Marga 15 TPD Napier CBG Financial Model.xlsx.
- **Any nearby CGD.** City-gate access is not limited to the primary GA. `capByGaResidual81` is empty — GA residual stays on the card as context; GAIL is assumed to buy wherever demand needs it.
- **Prices.** Base case stays ACP ₹2,110/MMBtu. Downside realisation is floored at the GAIL sync price ₹1,478/MMBtu (`syncPriceFloor81`), so both workbook prices enter the score.
- **Transport.** Cascade road km uses volume-weighted outlets; short routed trips shrink toward detour 1.35 under 8.1 so a ~10 km calibration cannot set 40 km outlets.
- **Cluster.** Select “Your registered project” so the own plant is not counted as a neighbour; the card warns when a registered plant is within 5 km and none is selected.
- **Data.** GOBARdhan locator refreshed 2026-12-01T01:09 IST; Krishna 5.06 residual 27.83 TPD, Khammam 9.68 residual 10.75 TPD.
- Tests: `test/model81g-offtake-phased.test.js`; portfolio tests updated for interim default.

## Model 8.1: cow-dung sources, census density and water counted once — 1 December 2026

Under `8.1 (beta)` only; `7.3k` is unchanged.

- **Goshalas, dairy farms and cattle sheds (new source check "Cow dung sites").** `api/osm.js` has an opt-in `livestock` part (`/api/osm?parts=livestock`, 50 km box, 15 km fallback); no new function file (still 12). Tag searches (`amenity=animal_shelter|animal_breeding`, `building=cowshed`, cattle `landuse=farmyard`, `farm=dairy`) plus narrow name searches (gaushala, goshala, pinjrapol; dairy/cattle farm). `shared/livestock-classify.js` keeps goshalas, dairy farms and sheds and drops dairy plants, chilling centres, sweet shops, restaurants and dog pounds. The default `/api/osm` call does not run it, so the other parts keep their time budget. **Not verified against live Overpass**: this sandbox's Overpass mirror returns empty data for every query (including New York), so the query is covered by classifier and string tests only; the UI was checked with a mocked response.
- **Dung supply (`src/livestock-sites.js`, library constant `livestock_sites`, status `estimated`).** OSM never carries a herd, so each site gets a herd prior (goshala 100 head, dairy farm 40, shed 15; low/high bands), a tagged `capacity` replaces it, dung per head follows the cattle/buffalo mix from the library, a collectable share (0.5-0.75 for stalled animals) and a share the owner would actually supply (0.5, 0.25-0.8). Mapped sites are a floor. Sites inside the supply radius feed `supply.cattle_dung.annualT` (a user-entered figure wins), the competition gross for dung, and the cow-dung feedstock score with a band from the low/high priors. No mapped site leaves dung unresolved, not zero. Cow dung only affects the score when the mix gives it a gas share. Scale check: dung needs about 50 t per t of CBG, so a 100-head goshala supports about 0.007 TPD; dung is a co-substrate, not a main feed.
- **Panel and map.** New section "Cow dung: goshalas and dairy farms" (Supply tab) with counts, herd, dung, TPD it could support, site table and the priors' source; map group "Goshalas and dairy farms".
- **District bovine density.** `live.livestockCensus` is the district row of the Livestock Census snapshot; under 8.1 it fills `dairyDensityPerKm2` (Napier switching x clamp(1 - density/400, 0.6, 1)). Only Khammam has a head count; its area (4,361 km2) was verified on the district portal today, density 117/km2 (about -29% Napier switching for Khammam pins). The head count's basis year is unverified (`district_context.csv` says 2012/2017). Other districts stay blank until `DATA_GOV_LIVESTOCK_RESOURCE` is supplied; the panel says so.
- **Water counted once.** Water still limits usable acres, yield and the irrigation criterion. 8.1 removes the zone water score from the seasonality criterion (now `procurement_seasonality_81`: how uneven the irrigation need is, minus a short-buffer penalty) and from the supply bottleneck multiplier. Effect on the standard fixture, Napier score at well depth 5/15/30 m: 7.3k 0.776/0.734/0.648; 8.1 0.731/0.695/0.620 (8.1 also uses the stricter land accounting).
- Not done: non-registered biomass buyers as competition (no volumes, and sugar mills and power plants do not buy Napier), and dairy-farm fodder demand from mapped herds.
- Tests: `test/model81f-livestock-water.test.js`.

## Model 8.1: CGD connectivity aid, headline basis and land accounting — 1 December 2026

Under `8.1 (beta)` only; `7.3k` is unchanged.

- **GA-derived station absorption was removed (user decision, 1 Dec 2026).** Cascade outlets use the general CGD station value again: 1,000 kg/day per CNG station and 2,000 per mother station, with the low/high spread. The `ga_station_absorption` dataset stays in the data pipeline but the model does not read it.
- **CGD connectivity aid (H8/4.1.5, 4.1.8).** The CGD spur pipe gets 50% financial assistance, capped at the steel norm (₹1 cr/km, so ₹50 lakh/km) and limited to 75 km. The planning pipe rate is treated as steel. Skid, metering and compression are not aided. `cgdConnectivityAid()` in `delivery-model.js`; `delivery().pipelineAidInr`; net `pipelineCapital` in `engine.js`. Trunk is not aided: H8/5.3.3 says the trunk cluster is built and owned by GAIL, so the plant's spur clause is unconfirmed.
- **Headline basis.** The decision summary's "Delivered cost and margin" block adds the route-portfolio base and downside margins that the score uses.
- **Land accounting and the feedstock band (`src/land-accounts.js`, `land_accounting` constant).** Candidate land is cultivated agricultural land only. Within the catchment radius X the class map is split into cropland, built area (buildings, roads, industry), water and flooded vegetation, trees, and rangeland plus bare ground (unused or non-agricultural); everything except cropland is removed. Inside the crop pixels, roads, tracks, canals, bunds, farmsteads, small industrial plots and fallow cannot be seen on a 10 m map, so two planning priors remove them (sub-pixel loss 5%, pessimistic 10%, optimistic 3%; cultivated share 85%, 70%, 95%; status `estimated`). Procurable acres are cultivated acres × the procurable share (`conv[40]`, 5%). This replaces the class conversion of 7.3k, which also counted 30% of rangeland, 20% shrub and 10% bare ground. The feedstock band is now the Napier score recomputed with land at its pessimistic and optimistic accounting (`landBand`); it is widest where land roughly meets demand. The Feedstock panel shows the accounting table.
- **Land cover unavailable.** The accounting uses the cropland-share prior (35% of the circle, range 10–60%) with the same allowances instead of the 0.5% catchment fallback, and the whole band is counted as unresolved: the feedstock unresolved range was zero-width in this case before. `7.3k` keeps its zero-width band and 0.5% fallback.
- **Missing land ring.** Under 8.1, if one radius ring times out (the 20 km ring often does), `landAreaAt()` in `land-accounts.js` interpolates its class areas from the neighbouring observed rings by circle area, and the feedstock evidence cap (0.5 when any ring up to the selected radius is unobserved) no longer applies; 7.3k keeps the cap. `api/landcover.js` also retries failed rings one at a time within a 30 s budget. Trunk-adjacent pin check (16.880975, 80.238148): site score 63 → 70 (planning range 61–78); the remaining shortfall is the equal-weight route portfolio (pipeline access 61, cascade depth 30, delivery 28).
- Real check (Penuganchiprolu pin, 25 km default radius): procurable acres 28,965 under 7.3k and 15,050 under 8.1; Napier score 0.755 → 0.715.
- Tests: `test/model81d-cgd-aid.test.js`, `test/model81e-land-accounting.test.js`.

Still open: `7.3k` keeps the flat absorption, the old unabsorbed-gas rule, the 0.5% land fallback and the zero-width unresolved band. The two land priors are not measured; replace them with Dharani/Bhoomi cultivated-area records when available.

## Model 8.1 cascade transport payment per outlet — 30 November 2026

Under `8.1 (beta)` only. The outlet search already reaches 120 km straight line (80 outlets, 100 km road); gas that nearer outlets cannot absorb goes to the next stations out and is never treated as unsold. The transport slab (₹0 up to 50 km, ₹1.50 above 50 up to 75, ₹2.50 above 75, one-way road km, `transport_pay_bands`, status `verify`) is now credited per outlet band: `cascadeAllocation()` returns `bands` and `transportPayKg`, estimation stores `cascadeTransportPayKg`, and `routeCredits()` uses it instead of one slab at the weighted distance. A manual road distance override keeps the single slab. `7.3k` is unchanged. Haul and fleet cost is exposed as `delivery().cascadeHaulKg`; the outlet plan panel shows it per kg and per one-way km, the payment bands and each outlet's payment. Tests: `test/model81c-cascade-pay.test.js`.

Gas that the nearest outlets cannot absorb is costed at the 100 km search limit under 8.1 (it was costed at about 1.5× the farthest outlet used, which made a small cluster look cheap). `7.3k` keeps the old rule and should get the same fix only after user sign-off. The plan panel also states the payments minus haul cost, in ₹/kg, for each cluster.

Still open: GA-derived absorption per station (449 / 414 kg/day) is not wired into the allocation (flat 1,000 kg/day CNG, 2,000 mother); handbook pipeline aid (CGD connectivity 50% FA, ₹50 lakh/km steel, ₹7.5 lakh/km MDPE, up to 75 km) is not applied to the pipeline route capital.

## Model 8.1 route portfolio (offtake price generalised over routes) — 30 November 2026

**Problem.** `gailRoute()` picked one route by straight-line reach (trunk ≤ 25 km, then CGD DC unit ≤ 40 km, then cascade, each with a positive margin) and used it for both Cost & margin (30%) and the offtake credit (25%). Which route GAIL or the CGD entity actually assigns is unknown and no probability is published, so the single pick was a hidden assumption: scores jumped at the 25/40 km thresholds, and the GA-residual cap never applied beside a trunk (GA 2 TPD scored the same as 13.9 TPD).

**Change (only under `8.1 (beta)`; 7.3k is untouched).** `routePortfolio()` in `src/sitescore.js` values every feasible route together with user-editable relative weights (`route_portfolio` in `feedstock_library.json`, equal by default; Settings > Route weights; stored as `routeWeights`):
- feasible = trunk within 25 km, CGD within 40 km, cascade, each with a positive base margin; infeasible routes are dropped and the rest share their weight (equal share if no weighted route is feasible);
- base margin, delivery, feedstock, power, capital, lead time and the GAIL offtake credit are the weighted mean; the downside margin is the worst feasible route;
- the GA-residual cap now applies to the CGD and cascade members, so a small GA lowers the credit even beside a trunk;
- Pipeline injection access is the route-weighted mean of trunk and CGD access, and timing is route-weighted;
- a confirmed delivery route still overrides the portfolio.
The price stack is unchanged: ₹98.01/kg ACP on every route, plus the route payments (cascade ₹8/kg, CGD ₹2/kg, trunk ₹2/kg inferred), all unverified under ACP; cascade keeps ₹8/kg in the base case (user decision 30 Nov 2026). Tests: `test/model81b-portfolio.test.js`.

**Known limit.** The portfolio does not reward having several independent routes, and cascade is assumed to find outlets, so a site with no pipeline within 60 km still scores about the same as a trunk-adjacent one while the ₹8/kg payment stands (at ₹2/kg it falls to 62 against 64).

## Model 8.1a: Data pipeline, manifest & safe rollout — 30 November 2026

**Safe rollout toggle.** Added `src/config/scoring-mode.js` and a Settings toggle **Scoring model: `7.3k` | `8.1 (beta)`** (default `7.3k`). `SCORE_MODEL_VERSION` stays `screening-7.3k` until B7 calibration passes; `MODEL_81_VERSION = '8.1a'` activates when `8.1 (beta)` is selected, and `savedAssessment()` flags version mismatches as `"Older model — reassess"`.

**Constants metadata (`feedstock_library.json`).** All `globals` entries now carry `{ value, unit, source, clause?, status: verified|estimated|verify, asOf }`, including `aptg_grid_bbox`, `aptg_tile_deg`, `ga_station_absorption_band`, `buildings_min_confidence`, `cropland_ndvi_threshold`, `grid_cell_m`, `snapshot_stale_days`, and `handbook_policy_2026` (33 clause-referenced GOBARdhan Handbook 2026 constants).

**Pipeline (`scripts/data/`).** Added shared runner (`run.mjs`), manifest validator (`lib/manifest.mjs`), concurrency-2 I/O (`lib/io.mjs`), shared tile math (`shared/grid-tile.js`), multi-operator CGD station parsers (`shared/cgd-adapters.js`), derived GA absorption (`shared/ga-absorption.js`), and 10 dataset fetchers (`gobardhan`, `cgd_stations`, `ga_station_absorption`, `settlements`, `buildings`, `cropland_irrigation`, `waterways`, `power_assets`, `livestock`, `policy`). Added npm scripts `data:live`, `data:monthly`, `data:heavy`, `data:all` and `.github/workflows/data-refresh.yml` (weekly `data:live`, monthly 1st `data:monthly`, PR from `data/auto`, never pushing directly to `main`).

**Initial seeded snapshots.** Seeded verified local snapshots (`gobardhan`: 1,602 records; `cgd_stations`: 426 stations; `ga_station_absorption`: 312 GAs — Krishna `5.06` 449 kg/day across 31 operational stations, Khammam `9.68` 414 kg/day across 13 operational stations; `livestock`: Khammam Census counts from `district_context.csv`; `policy`: 33 handbook constants).

**App integration & Vercel limits.** `src/live/snapshots.js` loads `manifest.json`, `snapshots/*.json`, and `grids/*/*.json.gz` non-blocking with `feedstock_library.json` fallback (`status: 'estimated'`). `src/live/site-snapshots.js` caches per-saved-site `flood`, `groundwater`, `soil`, `weather`, and `routes`. Extended existing `api/refresh.js` (keeping total `api/*.js` functions at 12, respecting Vercel Hobby limit and 2-job concurrency) and upgraded Settings → **Data & sources** with manifest age badges, source links, and **Refresh now**. Tests: `test/data-pipeline.test.js`, `test/model81a-rollout.test.js`.

## Model 7.3h: Napier mill price, milder downside, equity test, opex priors — 30 November 2026

**Napier.** User decision: Napier delivered to the mill within 15–20 km is ₹1,100/t. `napier_mill_price` in the library anchors the zone price: ex-farm = ₹1,100 less the two-way haul at the 17.5 km reference radius (road factor 1.35); zones further out add their own haul. Entering any farm cost input (lease, fertiliser, labour and so on) switches back to the bottom-up cost-plus build, which stays in each zone as `bottomUpPerT` (about ₹1,540/t ex-farm). At the Penuganchiprolu test pin the delivered cost fell from ₹1,674/t to ₹997/t and feedstock from ₹41.9 to ₹24.9/kg CBG. The feedstock evidence cap (0.8 for mapped, unverified land) now binds.

**Downside.** Price, feed, power and yield shocks are combined as the root of the sum of squares of their rupee impacts (each scaled by that ratio), because they are independent P90-size deviations, not simultaneous worst cases. The cascade transport payment stays in the downside (handbook cl. 3.2.3, separately compensated); the compression payment and state incentive are excluded. The cash-flow downside and P90 use the same scale.

**Equity test.** Applied only when promoter equity is entered. Otherwise the equity the base case needs is reported (the 15% prior was below the 30% the 70% debt share implies, so every site failed by construction).

**Opex priors** (`opex_priors`, sources in the library): staff 15 + 1.25 × TPD at ₹4.3 lakh each; maintenance 4% of EPC; consumables ₹2 lakh/TPD plus insurance 0.3% of EPC. For 15 TPD these replace ₹60 lakh labour, 2% maintenance and ₹30 lakh other.

**Not changed (no source):** 6-month debt moratorium and 100% base utilisation. Both flatter the base case; year-1 DSCR includes the ramp year.

**Effect, Penuganchiprolu pin, 15 TPD:** base margin ₹16.6 → ₹28.5/kg; downside −₹19.7 → +₹4.5/kg; equity IRR 54%; P90 minimum DSCR 0.35 (year-1 ramp), still not bankable on screening.

## Model 7.3g: GA residual caps CGD-route GAIL offtake — 29 November 2026

**User decision.** Apply GOBARdhan handbook cl. 5.3.1. A CGD-route firm request may not exceed the residual intake capacity of the primary GA or adjacent secondary GAs (cl. 5.1.1: GAs sharing a boundary), and one request may select several GAs (process step 1). The trunk route has no such cap (cl. 7). This replaces the earlier rule that GA residual was information only.

**Change.** `gaCapacity()` sums the residual TPD of the pin's GA and adjacent GAs. `gailRoute()` multiplies the CGD and cascade credit by min(1, summed residual / plant TPD). Trunk is uncapped. If no GA capacity is known on a CGD-route pin, the factor is unresolved (0.5 midpoint, 0–1 band), never full. GA polygons are not published, so adjacent GAs are approximated as the GAs of registered plants and gas stations within `gail_offtake.gaNeighbourKm` (60 km, judgement); `analyse()` returns them as `gaOptions`. `ga.json` and the public refresh now carry all 312 GAs in India, not 20 AP/TG GAs. Wording in the panel, summary, compare table and report updated. Version `screening-7.3g`. Tests: `test/model73e-gail.test.js` (trunk uncapped; 5.38 / 15 cap with own GA only; full with an adjacent 13.92 TPD GA; zero residual gives zero; unknown stays unresolved).

**Effect.** No change where the GAIL route is trunk: tap-off within 25 km and positive trunk margin. That covers all current top pins, Dendukuru (16.3 km) and Khammam town (24.3 km). Pins that fall back to CGD or cascade are capped. A Khammam GA 9.68 pin with only its own 5.38 TPD scores 36% on the 25% factor; with Krishna 5.06 (13.92 TPD) adjacent it is 100%.

## Model 7.3f: GAIL tripartite offtake per the GOBARdhan handbook — 29 November 2026

Checked against the GOBARdhan Handbook (Assured Offtake guidelines). Firm offtake on both the CGD route and the trunk route is a Tripartite Agreement with GAIL as Synchro Operator, party to every agreement and responsible for payment (cl. 4.2, 7.1, 8.3.2). Assured offtake covers up to 100% of CBG available for sale at the producer's option (cl. 2.3.1). The CGD entity chooses the delivery mode, and cascade at a retail outlet is one of the listed modes (cl. 3.2 vi, 4.3). `gail_offtake.credit` is therefore 1.0 for trunk, CGD and cascade (status verified); the cascade value was 0.8 in 7.3e. Route preference (trunk, then CGD DC unit, then cascade) still sets the GAIL route for timing. A user-selected reasonable-endeavours arrangement still credits 0.4: the handbook says it is not a firm commitment (cl. 3.8, 5.4.2) and does not apply to trunk (cl. 7.2). Offtaker take-or-pay is 90% of nominated quantity from year 2, none in year 1 (App. I 1.6).

**GA cap.** Applied in 7.3g (see above).

**Effect.** Pins whose GAIL route is cascade gain about 1 point (offtake factor 0.8 → 1.0). The top pins in the 7.3e table use trunk and are unchanged (77, 77, 76, 76).

## Model 7.3e: GAIL offtake by route preference — 29 November 2026

**User rule.** The buyer is always GAIL (GOBARdhan). Trunk tap-off injection and CGD network injection through decompression (DC) units both take 100% of output; preference trunk, then CGD DC unit, then cascades to nearby CGD stations. Buyer quantity is therefore no longer an unresolved 0.5 midpoint.

**Change.** `gailRoute()` in `src/sitescore.js` picks the first route in `gail_offtake.routePreference` that is within reach (trunk tap-off ≤ 25 km, city gate ≤ 40 km, straight line) and has a positive base margin; otherwise the last preference. The 25% offtake factor is renamed "GAIL offtake quantity" and credits `gail_offtake.credit` (trunk 1.0, CGD 1.0, cascade 0.8; cascade value is judgement). An entered buyer quantity still overrides it, and a reasonable-endeavours arrangement still multiplies it by 0.4. Timing uses the GAIL route's lead time. Pressure and quality now score 0.8 on every route (GAIL's injection and CBG specifications are standard; site metering unconfirmed) instead of 0.5 for pipelines. Cost & margin still uses the route with the best margin. The CGD route is labelled "CGD network (DC unit)". Version `screening-7.3e`. Tests: `test/model73e-gail.test.js`.

**Effect.** Ideal synthetic site 78 → 80. Live re-run of the 7.3d top pins (dev server, 29 Nov 2026), all with GAIL via trunk at 100%:

| Pin (lat, lon) | Near | Score | Cost | Offtake | Feedstock | Water | Power | Note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 16.7129, 80.5805 | TOP-2, 2 km NW | 77 | 70 | 90 | 76 | 75 | 74 | |
| 16.7181, 80.5938 | TOP-2, 2 km N | 77 | 70 | 88 | 77 | 75 | 74 | |
| 16.7729, 80.4650 | MLV-6, 2 km SW | 76 | 69 | 88 | 76 | 74 | 74 | |
| 16.7316, 80.5938 | TOP-2, 3.5 km N | 76 | 69 | 87 | 76 | 74 | 73 | |
| 16.7857, 80.4971 | MLV-6, 2 km E | — | | 85 | 74 | 72 | | Flood gate fail: height above drainage 0 m |

## Model 7.3d: Cost & margin benchmarks re-pegged — 29 November 2026

**Problem.** No site could pass about 72. Three of the six Cost & margin benchmarks still used the 7.2 cost base after 7.3 raised capex to the ₹6.5 cr/TPD Napier prior and stacked five shocks into the downside. An ideal synthetic site (tap-off 1 km, CGS 2 km, 10 stations, safe groundwater at 3 m, 11 kV at 0.2 km) scored 72; with a confirmed firm buyer for 100% of output it scored 75. Plant capital (₹26.6/kg against a ₹10–20/kg scale) scored 0 at every site; downside (−17% against +20%/−20%) scored about 6; base margin needed 40% of net price for 100.

**Change.** `ECONOMICS_SCALE` moved from `src/sitescore.js` to `economics_scale` in `feedstock_library.json` (status estimated). Margin 25% of net price scores 100 (was 40%); downside +5% scores 100 and −30% scores 0 (was +20%/−20%); plant capital ₹18/kg scores 100 and ₹35/kg scores 0 (was ₹10/₹20). Delivery, feedstock and electricity scales unchanged. Part weights unchanged. Version `screening-7.3d`; older saved sites show "Older model — reassess". Tests: `test/model73d-scale.test.js`.

**Effect.** Ideal synthetic site 72 → 78 without a buyer, 75 → 81 with a confirmed firm buyer. 80+ therefore needs entered buyer evidence; map position alone tops out in the high 70s.

**Live scan (dev server, 29 Nov 2026).** 64 pins at 2–3.5 km around MLV-5, MLV-6, MLV-7, Lanco TOP-2 and MLV-8; 14 clear the 1.5 km mapped-habitation setback (OSM places and residential). Best, all with no critical gate:

| Pin (lat, lon) | Near | Madhira km | Score | Cost | Offtake | Feedstock | Water | Power |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 16.7857, 80.4971 | MLV-6, 2 km E | 20.1 | 75 | 70 | 81 | 76 | 75 | 74 |
| 16.7129, 80.5805 | TOP-2, 2 km NW | 32.1 | 75 | 70 | 81 | 76 | 75 | 74 |
| 16.7181, 80.5938 | TOP-2, 2 km N | 32.7 | 75 | 70 | 80 | 77 | 75 | 74 |
| 16.7729, 80.4650 | MLV-6, 2 km SW | 19.1 | 74 | 68 | 79 | 75 | 74 | 74 |
| 16.7316, 80.5938 | TOP-2, 3.5 km N | 31.7 | 74 | 69 | 78 | 76 | 74 | 73 |

MLV-7 (16.887, 80.243) and MLV-6 (16.786, 80.478) themselves fail the setback (1.25 km and 0.43 km). Habitation distance is mapped OSM data; verify on the ground.

## 7.3 final audit — 29 November 2026

**Checks**
- **Tests and build:** `npm test` (all pass, including `test/audit73.test.js`) and `npm run build` pass.
- **Literal grep** (`0.05237`, `110.5`, `tpd*3`, ₹/kg literals) in `src/` and `api/`: clean.
  - The unused `MMBTU_PER_KG = 0.05237` in `feasibility.js` and a stale ₹110.5 comment in `engine.js` were removed.
  - `110.57` hits are the km-per-degree constant, not a price.
  - Price and energy figures now live only in `feedstock_library.json`.
- **GA residual:** has zero effect. `test/audit73.test.js` runs the full `evaluateSite` pipeline with residual 0 and 100. Score, range, gates, parts, decision, economics and investment case are identical; only `decision.flags` differs.
- **Saved 7.2 sites:**
  - They show "Older model — reassess" and are not rankable.
  - Reopened 7.2 inputs (`priceMmbtu 2110`, `energyMmbtuKg 0.05237`) re-derive to the ACP basis (`priceBasisCorrected`). They produce a 7.3c score, a flood gate and an investment case without errors.
- **Bug found and fixed during the audit:** after loan payoff, a floating-point debt residue produced near-zero debt service and absurd average DSCRs. Balances below ₹1 are now zeroed, and DSCR years need debt service above ₹1,000. Regression test added.

**Before/after: live, 15 TPD Napier, default planning priors, browser at 16:10–16:20 IST**

"Before" is commit `90eccec` (screening-7.2), served from a worktree.

| Pin | Model | Score (range) | Verdict | Best route | Full cost ₹/kg | Base margin ₹/kg | Downside ₹/kg | New 7.3 outputs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MLV-7 (16.887, 80.243) | 7.2 | 78 (64–86) | Constraint to resolve (habitation 1.25 km) | Trunk, margin ₹39.63 | 74.63 | 32.55 | 11.97 | – |
| MLV-7 | 7.3c | 68 (54–77) | Constraint to resolve (habitation 1.25 km) | Cascade, margin ₹16.81 | 81.28 | 16.81 | −21.05 | See note 1 |
| Dendukuru (16.912, 80.401) | 7.2 | 64 (48–76) | Compare and investigate | – (cost & margin not a strength) | 77.85 | 29.33 | 8.29 | – |
| Dendukuru | 7.3c | 59 (43–71) | Margin sensitive to downside | Cascade, margin ₹13.71 | 84.38 | 13.71 | −24.58 | See note 2 |

1. MLV-7 on 7.3c:
   - Napier competition 1.6%.
   - Flood screen: review (HAND 4.7 m).
   - FOM coverage 89% (disposal ₹0.19/kg).
   - GA info flag (13.92 < 15 TPD).
   - Equity IRR 38.5%, NPV ₹59.8 Cr.
   - P90 minimum DSCR −0.78. Not bankable on screening.
2. Dendukuru on 7.3c:
   - Napier competition 2.5%, or 1.3% with Harivi P-HAPL-TS-0001 selected as own project.
   - Flood screen: pass (HAND 13.5 m).
   - FOM coverage 89%.
   - GA info flag (5.38 < 15 TPD).
   - Equity IRR 34.2%, NPV ₹50.2 Cr, minimum DSCR 1.10.
   - P90 minimum DSCR −0.92. Not bankable on screening.

**Main drivers of the change**
- **Price basis (7.3a):** gross price falls from ₹110.5 to ₹98.0/kg, about −₹12/kg.
- **Feed-weighted capex prior:** Napier at 6.5 Cr/TPD.
- **Digestate disposal:** small, about ₹0.2/kg.
- **Downside:** now adds yield −15% on fixed cost and excludes the delivery payments.
- **Best route switches to cascade** at both pins: the unverified ₹8/kg cascade compression payment is in the base case (user default).

**Investment result at both pins:** "Not bankable on screening" for two reasons:
1. The P90 combined stress loses money.
2. Base peak equity (about ₹29 Cr) exceeds the 15% equity prior (₹14.9 Cr); enter actual promoter equity.

**Constants still marked "verify"** (`toVerify()`):

| Key | Value | What to confirm |
| --- | --- | --- |
| `default_price_scheme` | `acp_gobardhan` (ACP ₹2,110/MMBtu on 0.04645 MMBtu/kg = ₹98/kg) | ACP is active and applies to this plant/buyer |
| `compression_pay_inr_per_kg` | cascade 8, DCU 8, CGD 2, trunk 2 ₹/kg | Paid on top of ACP? ACP is stated excluding compression |
| `transport_pay_bands` | ≤50 km 0, ≤75 km 1.5, >75 km 2.5 ₹/kg (cascade) | Applicability under ACP |
| `include_delivery_pay_in_base` | true | Keep in base once the two items above are confirmed |
| `central_capital_assistance` | ₹1.25 Cr/TPD + 50% machinery up to ₹0.75 Cr/TPD, cap ₹30 Cr; tranches 25/25/50 at COD−6/COD/COD+12; final tranche PLF 75%→full, 50%→nil; liquid-feed exclusion | Against the GOBARdhan/MNRE handbook text |
| `state_incentive` | AP and TG: 20% of FCI, cap ₹1 Cr/TPD, 5 years (AP min 10 TPD) | AP ICE Policy terms; TG has no published CBG terms (placeholder) |
| `bank_guarantee` | 1.5%/yr fee, 10% cash margin | Lender and MNRE terms for early tranche release |

All other new constants are status "estimated" (judgement priors with ranges). None are "verified" except the price schemes' published ₹/MMBtu.

**Not built:** the optional surface-water occurrence map layer (B3).

## Model 7.3c: investment case — 29 November 2026

- `src/cashflow.js`: a monthly 15-year cash flow with construction S-curve, capitalised interest during construction, ramp-up, working capital, aid tranches with PLF scaling, bridge loan and bank guarantee, state incentive, and debt with a moratorium.
- Outputs: project/equity IRR, NPV at 12%, DSCR, peak equity, payback and break-evens.
- Six scenarios, including P90 combined. Decision: "Bankable on screening" when P90 minimum DSCR ≥ 1.2 and peak equity ≤ available equity (prior 15%).
- UI: Costs → Investment case. The saved snapshot stores the investment summary, and Compare ranks by equity NPV.
- Version `screening-7.3c`. Tests: `test/cashflow.test.js` (11).

## Model 7.3b: data-driven additions — 29 November 2026

Phase B of `docs/SCORING_REVIEW_7.3.md`. Version `screening-7.3b`.

- **B1 feedstock competition** (`src/competition.js`): registered plants reduce each feed's supply by status × feed match × circle overlap, capped at 60%. Per-feed `competingByFeed`; your entry wins only if larger. Optional dairy-density switching factor. A "Competing plants" table is in Supply. Tests: `test/competition.test.js` (11). At MLV-7, Napier competition is 1.6%.
- **B2 offtake firmness:** `offtakeArrangement` scales the accepted-quantity factor (reasonable endeavours × 0.4, firm × 1; no quantity stays unresolved). The GA residual is now an information flag only (`infoFlags`, `decision.flags`), shown under "Information". Tests: `test/model73b-offtake.test.js` and the extended GA-independence test in `test/feasibility.test.js`.
- **B3 flood gate:** `api/_lib/flood.js` (served as `/api/landcover?kind=flood`) reads JRC GSW occurrence and the Copernicus GLO-30 DEM to compute occurrence at the pin, the maximum within 500 m and a HAND proxy. `floodGate` gives fail, review (a material constraint), pass or pending, and a field check overrides it. The Utilities tab shows a flood screen row, and Flood screen is an analysis task. Tests: `test/flood.test.js` (9). MLV-7 → review (HAND 4.7 m). The optional occurrence map layer is not built.
- **B4/B5 digestate and downside:** digestate mass against FOM demand within 30 km. A disposal cost row and a material constraint apply when coverage < 1. The downside adds yield −15% on fixed cost and a 6-month pipeline delay (gross cascade gap), with all labels from config. Tests: `test/model73b-digestate.test.js` (5). MLV-7: margin ₹16.81/kg, downside −₹21.05/kg.

## Model 7.3a: correctness fixes — 29 November 2026

Phase A of `docs/SCORING_REVIEW_7.3.md`. Version `screening-7.3a` (`SCORE_MODEL_VERSION` and `ESTIMATION_VERSION`); saved 7.2 sites show "Older model — reassess". Weights unchanged; GA residual still has no effect.

- **Config:** new constants in `public/data/feedstock_library.json` (`price_schemes`, `default_price_scheme`, `compression_pay_inr_per_kg`, `transport_pay_bands`, `include_delivery_pay_in_base`, `central_capital_assistance`, `state_incentive`, `machinery_capex_share`), read through `src/config/model-config.js`. POME is marked `liquid`.
- **A1 price scheme:** ACP ₹2,110 × 0.04645 = ₹98/kg (default); GAIL synchronisation ₹1,478 × 0.05237 = ₹77.4/kg. The old ₹110.5/kg default is migrated and flagged. A scheme select is in Costs → Project cost; sensitivity has an "ACP not active" row.
- **A2 delivery payments:** `deliveryCredit()` gives cascade ₹8 plus a transport band, and CGD/trunk ₹2, per route. They are in the base case, excluded from the downside, and labelled unverified under ACP in the route table.
- **A3 capital prior:** gas-share-weighted library ₹/TPD (Napier 6.5) with a ×0.8–×1.25 range; 15 TPD Napier = ₹97.5 cr.
- **A4 assistance:** `capitalAid()` (central main + machinery, ₹30 cr cap, PLF-scaled final tranche, liquid-feed exclusion; AP/TG 20% of FCI over 5 years). Central aid feeds debt, DSCR, peak equity and the bridge only. The state incentive is an annualised ₹/kg credit in the base margin. New inputs: machinery cost (prior 10% of EPC) and plant state (from the place lookup).
- **Tests:** `test/model73a.test.js` (16 tests). Three existing tests were adjusted. The cascade cost formula now subtracts the credit. The two tap-off distance tests in `strategic-score.test.js` now run with payments set to zero, so they still test physical route cost. 183 tests and the build pass.
- **Browser check, 16.887, 80.243 (MLV-7), 15 TPD Napier, live sources:** score 68 (7.2: 77). Best route cascade, margin ₹17.01/kg (trunk ₹16.59/kg; 7.2: trunk ₹39.35/kg). Downside −₹14.88/kg is a material constraint. Central aid ₹23.63 cr, debt ₹54.07 cr, peak equity ₹25.42 cr, DSCR 2.29. AP incentive +₹3.02/kg. The synchronisation scheme gives −₹2.78/kg.
- **Watch:** with the ₹8/kg cascade payment in the base case, cascade can outrank a pipeline beside a tap-off. If the payment does not apply under ACP, the trunk wins at MLV-7.

## Model 7.2: strategic site score — 29 November 2026

- **Weights:** Cost & margin 30, Gas offtake & route access 25, Feedstock & land 25, Plant water 12, Power access 8. Offtake equals feedstock. GA residual is still excluded. Manual mode keeps the legacy 35/35/20/10.
- **Cost & margin** (`economicsFactors` in `src/sitescore.js`): full economics on cascade, CGD and trunk (`routeEconomics` in `src/assessment.js`). The best base margin sets the score; a confirmed offtake fixes it to the contracted route. Margin, downside, delivery, feedstock, electricity and plant capital are each scored against fixed ₹/kg benchmarks (`ECONOMICS_SCALE`).
- **Gas offtake & route access:** pipeline injection access by distance, cascade market depth from the outlet plan, GAIL cluster potential (registered plants within 25 km of the nearest tap-off, `tapCluster` in `analyse()`), buyer quantity, best-route timing, and pressure/quality. Delivery cost is no longer double-counted here.
- **UI:** five score tiles; Costs → "Cost & margin score by route"; the score proof, brief and saved-site compare show each part plus the score-basis route.
- **Tests:** `test/strategic-score.test.js`. 167 tests and the build pass. Formulas and scales are in `public/docs/ESTIMATION_MODEL.md`.

## Model 7.1: route-specific delivery and data-driven industry layer — 29 November 2026

- **Cascade costing:** cascade now uses the volume-weighted distance to the outlets that can absorb the output, instead of the nearest station alone. The Supply tab lists the outlets in an outlet plan.
- **Pipeline options:** trunk and CGD pipeline options are stored separately. The compare tool's common-basis recalculation uses each route's own distance, works, lead time and compression energy.
- **Route comparison table:** the Supply tab shows all three routes side by side.
- **Industries layer:** the "Feasibility reference" layer now combines the researched references, the 544-record public industry snapshot and industry records fetched for analysed pins. Category, role, status, source and state filters, and the legend counts, come from the records. Points cluster at low zoom.
- **Overlay fix:** fixed a start-up race where map overlays were never added if the base-map style finished loading first.
- **Saved sites:** sites saved under screening-7.0 show "Older model — reassess" until they are reopened and saved. See `public/docs/ESTIMATION_MODEL.md` for formulas and values.

## Model 7.0: audit, power, decision summary and data.gov registry — 29 November 2026

Audit fixes (each covered by a test in `test/model7.test.js` or `test/ui-state.test.js`):

- "Other auxiliaries" electricity was added twice to the process load. It is now counted once (15 TPD cascade ≈ 1.09 kWh/kg, not ≈ 1.17).
- The "unresolved inputs" score range mixed in the spread of known factors. It now varies only unresolved factors between 0 and 1, so it matches the sensitivity table.
- Water assessment returned NaN when groundwater data was partial. Missing values now stay unresolved instead of being treated as zero.
- Concurrent forced reloads shared a `Date.now()` cache key, and one caller's abort cancelled other callers' shared request. Shared requests are now reference-counted, forced reloads are distinct, and each source has its own timeout, epoch, cancel and retry. Superseded responses are discarded, and renders are coalesced (60 ms).
- Switching tabs reset the scroll position. Each view now keeps its own scroll position, and open sections survive re-renders.
- After a cancel, the progress header said "Analysis updated". It now says the checks were cancelled and the score uses planning ranges until they are retried.
- Saved/compared assessments did not carry cash, financing and capital per kg, delivery route, evidence index or unresolved range. Snapshot v4 stores them. Older v3 saves still load.

Added:

- A component electrical load table covering feed preparation, digestion, upgrading, compression (counted once), water pumping and auxiliaries. Average, peak, kVA and transformer sizes are disclosed.
- Verified supply-voltage rules: Telangana TGSPDCL GTCS cl. 3.2.2 and AP APERC FY2025-26 order cl. 6.1(1). The 11/33 kV candidate table includes permitted alternatives, rule exclusions with reasons, and overhead/underground options. Development charges and security deposit are shown as separate rows.
- The verified Telangana HT-I(A) FY2026-27 tariff, with kVAh converted to kWh at the power factor and the ToD effect averaged over a flat load. The AP energy rate is **not verified**: a planning rate is used and labelled, and only the AP demand charge (₹475/kVA/month) is verified.
- A Summary decision card answering: worth investigating, main advantages, main constraints, delivered cost and margin, dependable supply and buyers, unresolved facts with their score effect, and next actions. Every metric links to its evidence.
- A delivered-cost breakdown (cash, financing, annualised capital) and a one-at-a-time sensitivity table with decision-changing flags.
- Compare: a common-basis recalculation (price and delivery route only, no ranking across different capacity, days or recipe). Scope notes explain the cascade, CGD and trunk options.
- "Export feasibility brief" (Markdown).
- data.gov.in registry (`shared/datagov-registry.js`) and client (`api/_lib/datagov.js`): pagination, dedupe, schema validation, 6-hour cache, last-good fallback, and status classes (unconfigured, unauthorised, unavailable, rate-limited, empty, schema-mismatch, partial, outdated). An authentication failure is never retried, and the key is scrubbed from errors. The integration check at `/api/industries?kind=datagov` requires the research passcode session. A dataset counts as operational only when authentication succeeds, fields match and records are returned; HTTP 200 alone is not enough. Every registry entry is `verified:false` until checked with a real key.

Not done in this release: land and industry import validation beyond the existing pipelines (sections 4–5 of the brief), calibrated ML, and automatic paid research.

Validation: 150 tests and the production build pass. A browser check at 16.912, 80.401 covered all nine source checks (OSM power timed out and was shown as a gap), the radius change (25 km → 10 km updates the Napier share and delivered cost), tab scroll memory, the sensitivity table, cancel/retry and the brief export.

## Model 6.0 and analysis workspace — 29 November 2026

Added an actual nine-source progress tracker plus calculation step, five keyboard-accessible views, expandable panel, clickable summary metrics, commercial base/downside summary and retained full evidence/quote/workbench details. The progress bar completes with explicit source gaps and cancels cleanly when a pin is closed. No automatic paid research was added.

Power selection now excludes known wrong-state assets and ineligible voltage tags, does not invent supply from factory proximity, and separates demand sizing from mapped leads and confirmed connection evidence. Unknown power uses an unresolved neutral scenario with broad bounds. Power combines route/capital/evidence; automatic offtake combines network/delivery/quantity. Equal offtake/feedstock weights and GA exclusion remain. Confirmed zero buyer acceptance stays zero. All formula changes and planning limitations are documented in public/docs/ESTIMATION_MODEL.md.

Udyam access still needs an exact personal server-side DATA_GOV_API_KEY; the screenshot credential returned 403. Fixed short-page pagination so declared totals cannot be silently skipped.

Validation: 135 tests and production build pass; interactive workspace checks include real source progress, view navigation and expanded utility evidence.

## Industry connector pipelines — 29 November 2026

Implemented selected-pin /api/industries and /api/industries?kind=utilities, shared business normalisation, category/decision-role filters, optional map overlays, per-record provenance, export and repeatable industry:refresh snapshot ingestion. TGRAC uses explicit ID batches; APIIC uses stable WFS ordering and bounded pagination. OCMMS has a public-table adapter but currently fails from this host; Udyam validated schema requires DATA_GOV_API_KEY; FSSAI and operator disclosure feeds require authorised JSON exports. No CAPTCHA/restricted-service bypass is used. Persistent snapshot now contains 544 normalised public leads (Madhira-area government queries plus existing researched references); that is not statewide completeness. APIIC plot pagination is currently limited and disclosed.

Government voltage-tagged assets can replace the generic connection-distance scenario; unknown voltage, capacity, sanction and source survey dates stay unconfirmed. No score bonus is awarded from factory counts. Published rated mill capacities have labelled gross residue scenarios separate from procurable surplus. Allotment is not operating status. The map defaults stay uncluttered; industries and government gas segments are optional. Fixed the existing focus-toggle early-return so view-only changes apply immediately. See INDUSTRY_PIPELINES.md for adapters, configuration and CLI/export workflows.

## Power diagnostics and industry discovery — 29 November 2026

Industry lookup now uses bounding-box tag scans with final radial filtering, rather than four expensive 50 km around-geometry scans. It retains two workers, bounded retries and last-good data. A smaller fallback radius is explicit in metadata and final filtering. Counts disclose nearest-60 truncation. This remains incomplete OpenStreetMap coverage, not an MSME census. A live probe at 16.912/80.401 returned 72 raw bbox features in 3.6 seconds while the old query timed out; those raw features are not all inside the 50 km circle.

Power-panel diagnostics refer only to the power query; industry failures appear in feedstock sources. Score badges say /100. Preliminary kVA sizing is distinguished from daily energy and sanctioned load, with 70% load factor / 0.9 power factor disclosed. Annual energy and demand budgets are separate; fixed demand cost is charged for twelve months in the existing model. No score formula or GA weighting changed.

Official Udyam unit lists, OCMMS, Telangana Industries Directory, FSSAI, TGRAC/TGIIC ArcGIS, APIIC GIS and CPCB references are catalogued and linked in the industry panel. Their connectors are explicitly not connected; no government factory coordinates or surplus quantities are fabricated. Industry text no longer claims 33 kV from sector alone, dairy processing no longer implies dung, and feed mills do not imply poultry litter.

## Clean map controls and place search — 29 November 2026

One product header contains a single search input plus Map layers and Tools menus. Public layer counts/toggles and Clear layers sit in the layer menu; advanced filters remain in the drawer. Mobile uses two compact header rows. The separate Explore strip, floating search card, bottom tools bar and duplicated map caption are removed from the visible layout. Radius masking opacity is zero. Automatic land-raster shading is off by default; evidence fill is light, unknown cells transparent and ordinary grid borders hidden. Analysis markers default to gas context, with other groups optional. These changes do not alter scores.

Place search now uses /api/search: Photon forward geocoding with caching and in-flight deduplication, then Open-Meteo/GeoNames settlement fallback if unavailable or empty. No public Nominatim API is used. Photon has no AP/TG-only bbox; India is a location bias, not a geographic exclusion. PHOTON_SEARCH_URL can configure another HTTPS Photon endpoint. Place suggestions precede local CBG records. Enter submits geographic search even with no current results. Coordinates and explicit record selection still work. Aborted/late results are ignored and failures/no matches are shown. Typing never navigates automatically. Attribution is included. Public services remain best-effort; scaled commercial use needs a suitable hosted/self-hosted geocoder.

## Fetching repairs and manual research — 29 November 2026

Fixed the annual provider success path returning grid:null: it now downloads unrendered U8 TIFF pixels from exportImage, pins the same imagery year as acreage histograms, validates a single numeric band and crosswalks actual classes. Client API requests use a new spatial cache key. Land Intelligence defaults on in observed-cover mode, opens beside radius controls and retries layer installation on map idle without a setData/idle loop. Explicit radius changes fit the analysis extent once. Soil uses a new /api/soil WCS numeric raster (phh2o_0-5cm_mean, scaled /10, nodata preserved) with spatial coordinates and native cell dimensions, rather than the paused REST service. Other texture/nutrient properties are labelled unavailable. Live validation at 16.912,80.401 returned 2025 land pixels and all five acreage rings; WCS returned a 415×393 pH grid with 6.5 at the pin. These checks establish data retrieval, not soil fertility or field-level accuracy.

The original mirrors still failed on the deployed host. The Asia endpoint https://ovp.dresel.systems/api-as/interpreter (listed by https://wiki.openstreetmap.org/wiki/Overpass_API) returned four real line features within 12 km during validation and is now preferred. Requests identify the app and keep concurrency at two. OSM requests now use independent parts, two workers, all mirror options with bounded retries, and a labelled smaller-radius fallback. Per-part last-good cache can preserve geometry during failure but reports stale/ok:false; one failed part cannot erase successful water/power/settlement results. Partial provider remarks are not accepted as complete. Public OSM still cannot guarantee mapped feeder capacity or irrigation rights.

Paid AI research is manual after unlock; opening/changing pins and source updates no longer start a search. Engineering screening calculations remain automatic. The user's sample write-up is still pending review.

## Land Intelligence — initial environmental layer

Selected-pin analysis now includes an opt-in Land Intelligence overlay: groundwater context, point-local soil pH, observed raster class, conservative Napier screening and ownership-record coverage. A radius-clipped adaptive screening grid uses 0.5 km cells through 10 km, 1 km through 25 km and 2.5 km beyond, keeping the layer under 2,000 cells. These are not legal parcels, satellite-delineated fields or available acres. Imported parcel polygons retain full recorded outlines when their representative point is within radius; they are not clipped or summed as radius acreage.

Water context requires at least three QC-clean, dated observations within 20 km, up to eight, with inverse-distance and age weighting. Depth bands <=10, <=20 and >20 m describe monitoring context only; they do not establish bore yield or abstraction rights. Site soil is displayed only within 250 m of its sample coordinate. Raster cover requires an actual spatial grid, never annular totals. Napier screening excludes wooded/built/water/wetland/snow classes; absent crop/soil/water evidence stays grey and favourable growing conditions remain amber until irrigation and field verification. No new site-score weights are introduced.

Clicking cells opens dated well evidence, soil availability, mapped water-feature distance and record provenance. Owner names are shown only from imported records, which remain browser-local; complete records still say verify. No extra provider calls are made by this layer. Google field/crop API, AgriStack and Soil Health Card authentication are not connected. Google requires project allowlisting. SoilGrids official documentation reports REST paused; a spatial WCS adapter remains pending. References: https://developers.google.com/agricultural-understanding/api ; https://docs.isric.org/globaldata/soilgrids/ ; https://agristack.gov.in/ ; https://soilhealth.dac.gov.in/files/SHC_API_Integration_Guidelines.pdf

## Product workspace and scroll repair — 29 November 2026

The Perceptiqx-branded CBG Atlas opens with an uncluttered map and guided home card. First-use migration resets public overlay visibility only; saved sites are retained. Subsequent visits remember layer choices. Five top groups expose schematic pipelines, injection/valve points, gas stations, registered plants and resource references, with counts from loaded data. Enabling a group clears its stale filters. Clear layers affects public overlays; Reset map clears selection and filters without deleting browser saves.

Analysis uses one bounded vertical viewport with persistent section navigation, expand control and Back to top footer. Wide tables scroll horizontally without containing vertical wheel gestures. Source references use stacked expandable cards. Jumps scroll only the panel; source updates preserve section offsets and expanded details. Score tiles and the overall gauge open weighted explanations. The overview shows cost, margin, supply coverage, water, load and funding. The scoring model, equal offtake/feedstock weights and GA residual exclusion remain unchanged; the redesign adds no accuracy or approval claim.

Authentic brand SVG: https://www.perceptiqx.com/brand/logo-dark.svg. Responsive desktop cards/mobile analysis sheet respect reduced motion. Import/export remain available through the scrolling tools row on narrow screens.

## Capacity, inventory and finance update — model 5.0

The pin now offers 10/12/15/20 TPD × cascade/CGD/trunk comparison from the existing source snapshot, with costs, margins/downside, indicative DSCR, funding, supply gaps and an apply-to-draft action. Size-specific and route-specific quote reuse is prevented. Work is lazy, cancelable and yields between capacities. Site evaluation is shared by the live card and comparisons. Closing comparison invalidates pending work; saving/exporting during an input debounce first recalculates to prevent mismatched input/assessment snapshots.

Fixed defects: unused potential supply counted as inventory; permanent shortages masked by opening stock; explicit Napier supply caps overridden by satellite potential; confirmed zero water replaced by a discharge assumption; invalid recipes still showing profit; CGD and trunk distances conflated; variable water/procurement finance not scaling correctly with output; pipeline capital recovery counted in cash opex while connection assets were omitted from debt. Break-even now solves full fixed-design profit. Model documentation specifies approximations.

Browser-local saved comparison uses each frozen dated score/economics pair, exposes model/source status and prevents shared winner highlighting for old/incompatible scenarios. Imports validate coordinates and duplicate IDs; save/rename/remove/import storage failures are reported. CSV output defuses imported formula strings. The GeoTIFF fallback is dynamically loaded to reduce initial JavaScript.

## Procurement, land-source and sales update — 29 November 2026

Version 4.0 supersedes the previous acreage-only Napier scoring and browser SAS/raster primary path. The same-origin land API pins latest available annual imagery and computes sequential, validated radius histograms; unsigned ESA/AWS is an independent fallback. Representative annular zones assess spatial groundwater, pumping/irrigation, competing crops, lease/growing/harvest/storage, farmer margin and road haul. Zones are not survey parcels. The source catalog exposes 17 actual integration/access statuses; ownership records require official/authorised exports or licensed access, never inferred farmer details.

Feedstock scrutiny now uses six factors with water/supply bottlenecks and evidence ceilings. Costs update full economics and sales/cash-cycle risk, not just a nearby-station score. Mixed feedstocks keep independent supply coverage. Source errors and optional quote verification are explained without implying empty calculation fields. Missing individual parcels do not prevent automatic catchment calculation. At most two browser live jobs and two upstream operations per serverless instance run at once; land raster fallback is serial. New endpoints: `/api/routes` for one cached driving matrix; `/data/source_catalog.json` for source capabilities and restrictions. See published model documentation for formulas and numerical assumptions.

## Automatic estimation update — 29 November 2026

The latest user instruction supersedes the manual-entry behaviour described below. See `public/docs/ESTIMATION_MODEL.md` and `src/estimation.js` for formulas, explicit numerical priors, applicability and limits. A pin immediately shows water/power/irrigation/cost estimates, source coverage, a complete screening score and planning bands. Live monitoring/climate/OSM/land evidence replaces priors; engineering forms are optional advanced overrides. Local weighted-neighbour groundwater regression reports spatial held-out error where possible. Bore discharge, productivity, power capacity and quotes are never invented as observations. A demand-sized bore count does not self-confirm water availability. Farm parcels start coordinate-specific groundwater requests automatically.

Source ledger, weighted score proof, score-update history and versioned JSON export expose the reasoning. The economics view shows planning costs even with missing quotes and keeps evidence completeness separate. Primary sources, quoted values and explicit manual zeros take precedence over AI. AI unlock lasts eight hours; after unlock, research runs automatically for new pins. Citation/age/unit/range/locality/primary-source validation gates automatic parameter updates. Provider billing errors pause retry loops. No supervised power/drilling-success model or calibrated accuracy is claimed; a validated outcomes dataset is still required.

The model assumptions page is also published at `/docs/ESTIMATION_MODEL.md`. Tests cover offline complete scores, spatial diagnostics, stressed aquifers, unit conversion, multi-voltage substations, price/route effects, manual precedence, AI input validation and session security.

## Earlier behaviour changes (superseded where stated above)

- No bundled Harivi A/B/C candidate sites. Explicit browser-only site saving, with per-site inputs, evidence confirmations and a versioned assessment snapshot. Browser GeoJSON export/import includes scenarios.
- Equal weights: offtake 35%, feedstock 35%, plant water 20%, power 10%. Missing parts do not renormalise. Attractiveness and evidence readiness are separate. GA residual capacity is contextual only in cards/comparisons, never a decision gate or score input.
- Delivery-cost quotes influence offtake attractiveness. Gas proximity remains a screening proxy until buyer acceptance is entered. Nearby monitoring groundwater does not substitute for tested supply at the plant pin.
- Adjustable habitation setback is consistent in score and detailed checks; failures are independent of numerical score. Field evidence is required for high readiness. Own registered project can be excluded from competitors.
- Reset map clears selection, focus, rings and filters without deleting saved sites. No automatic radius zoom on every pin or source update. Closed panels abort requests and ignore late results. Land raster/shading loops yield to the UI and obsolete shading jobs are discarded.
- Server-side OSM lookups report partial errors, include 11/33 kV candidates, retain power/water geometry, and do not invent voltage for untagged lines. Public OSM availability is not utility capacity approval.
- Plant water levels/bore depth are entered at the selected pin. Regional monitoring wells retain source/date/distance and are contextual. Farm parcels have separate groundwater checks, irrigable acreage and measurements. Plant and farm boundaries can be imported as WGS84 GeoJSON.
- Feedstock gas-output shares, delivered costs, free supply, seasonal purchases, reserve, competition allowance, storage and own-farming costs. A lowest-entered-cost annual allocation suggests a mix or reports a shortage. Yield/mix/season defaults remain benchmarks.
- Cascade round-trip costs, payload/trips, fleet cycle and fixed costs; CGD/trunk pipeline capital/operations; interim cascade-to-pipeline scenario. User must enter routed/surveyed distances, delivery acceptance and quotes.
- Cost/realisation table, explicit missing inputs, downside margin, indicative debt service, gross funding and subsidy bridge scenario. No complete cost/profit is shown while key quotes are missing. Assessment exports as JSON with assumptions and evidence.

## Public refresh workflow

1. Load bundled data and last successful public snapshot immediately.
2. If the browser snapshot is over six hours old, check public sources in the background. Settings → **Refresh GOBARdhan / network data** triggers another check.
3. `/api/refresh` fetches the public GOBARdhan locator, public KVKs (`/api/v1/public/kvks`), and five Megha GIS layers, validates and converts the public records, and returns source-specific outcomes (two concurrent jobs).
4. Successful source groups replace their own public map data, indexes and search. Failures retain the previous data. No user sites are sent to this endpoint.
5. GOBARdhan replaces plants, IP/SVs, radius-derived links and GA context together; `gobardhan-kvks` replaces the KVK layer. Radius proximity does not mean approved cluster membership.
6. For blocked public portal access, Settings accepts a schema-validated official public locator JSON export or public KVK list. Authentication-only cluster membership is never queried.
7. Settings can invalidate live site caches and reload the currently selected site. Historical satellite/climate data retains its original vintage; a fresh fetch is not described as a new survey.
8. `npm run refresh-data -- --locator /path/to/locator.json` stages the original Python extraction and web-data build before replacing generated data. Without `--locator` it attempts the official public endpoint. This updates the deployable shared snapshot; the website button updates the visitor's public snapshot, not Git or a server filesystem.

## Research and deployment configuration

Set **server-side** environment variables in Vercel, or copy `server-settings.example` to ignored `.env.local` locally:

- `OPENAI_API_KEY`, optional `OPENAI_RESEARCH_MODEL` (documented default: `gpt-5.4-mini`). Uses Responses API with web search, citations, `store: false`, six tool calls and a response token limit.
- `ANTHROPIC_API_KEY`, optional `ANTHROPIC_MODEL` for the retained Anthropic path.
- `RESEARCH_PASSCODE` for authenticated research calls.

Settings shows only configured/missing booleans. API keys never go into browser storage or `VITE_` variables. The access passcode is kept in session memory, replacing old localStorage passcodes. Provider-specific research results expire after seven days and are unconfirmed; they cannot automatically change scores. A per-instance six-runs/hour limiter reduces accidental repeats; a shared distributed limiter is needed for a high-traffic public launch.

## Deliberate limits requiring more data or field evidence

- BGL, Torrent, MNGL, IndianOil, Godavari and AGP do not have validated structured refresh adapters in this release. Settings names these sources as manual review rather than claiming they refreshed. Seed mill/substation records likewise remain dated, approximate reference data.
- No verified canal-command polygons, parcel ownership feed, feeder spare-capacity feed or point-specific gas-injection acceptance is available in the repository. User imports, contracts, utility quotations and surveys are needed. Proximity is not availability.
- Mix suggestion is an annual cost allocation using entered supply and benchmark limits. It is not a biological process optimiser or a full seasonal LP. Monthly purchases/stock outputs are indicative; incompatible substrates, COD/TS/VS, storage degradation and hydraulic retention must be checked by the EPC.
- A single bore discharge must not be scaled to many independent bores without interference and seasonal pumping tests. Regional assessment balance is not an allocation entitlement.
- Routes are entered from surveys/routing evidence; schematic trunk lines are never used as surveyed alignments. Electricity and delivery connection costs are quote-driven.
- Financial outputs are a screening scenario, not a lender-grade DPR. Quote completeness is not independent verification. Grant eligibility/stacking, taxes, ramp-up schedule and financing structure need project-specific review.

## Validation

Run `npm test` and `npm run build`. Tests include deterministic model cases, GA-independence, missing data, water-demand sensitivity, source adapters, key handling, source failures, per-site isolation and late panel responses. API tests mock external services; they are not claims of successful live source or paid-provider access. Browser layout/interaction QA and live upstream verification must run on a host that allows network access and a local/preview server.

## screening-7.3i (30 Nov 2026): EPC Rs 5 cr/TPD plus separate project costs

User decision: Napier plant EPC is Rs 5 crore per TPD (was 6.5). Land, power connection, pre-operative and miscellaneous charges, loan processing and interest during construction are costs on top of EPC.

- `capex_inr_cr_per_tpd`: napier and default 5.0; paddy straw stays 6.5.
- `project_cost_priors` (library): 0.6 acres/TPD, Rs 30 lakh/acre plus 15% registration and development, pre-operative and contingency 6% of EPC, loan processing 1% of debt, interest during construction on half a year of the debt share. All are planning priors, not quotes.
- Estimation writes `plantLandAcres`, `landLakhPerAcre`, `landCapexCr` (acres x rate x 1.15) and `preopCr`. User entries (manual overrides) win.
- Engine adds land and `preopCr` to plant capital, and adds interest during construction (`idcCr`) to annualised capital. The cash-flow model capitalises its own interest, so IDC stays out of `fundedCapitalCr`.
- Power line, water and pipeline stay separate lines as before.

## Napier operating book (30 Nov 2026, within screening-7.3i; no score change)

`src/napier-book.js`, shown at the top of the Farm procurement section and exported as `napier-operating-book.csv`.

- Default Napier price has no lease line: Rs 1,100/t delivered at about 17.5 km less haul gives a farm-gate price; cost-plus delivered price = farm-gate + haul per straight-line km (two-way, road factor 1.35). Bands 5 to 30 km; flat Rs 1,100/t contract shown inside 20 km.
- Own-lease alternative carries lease, establishment, manure, labour, misc and irrigation per acre plus harvest, loading, storage and haul per tonne, with no farmer margin. Buy / lease mix table (0 to 100% own lease), volumes (t/day, loads/day, acres, cuts/day, stock, farmer float), walk-away distance against the 50% feedstock budget, sensitivities and computed operating rules.
- `farmCostAcreYr` (used when `ownFarmSharePct` > 0) was previously set equal to the buying price; it is now the real own-lease cost. Default own share is 0, so scores are unchanged.
- Library constant `napier_book` (bands, cuts per year, own-share steps, budget share, sensitivity steps). All priors, not quotes.
- Known finding: with the default growing-cost priors (about Rs 78,600/acre incl. lease and irrigation) the Rs 1,100/t market price does not cover a renting farmer. The book shows this reconciliation; enter real local farm costs to resolve it.

### Standard Napier farm rates (30 Nov 2026)

Reviewed against published AP/Telangana references (sources in `src/farm-defaults.js` `FARM_SOURCES`, shown on each estimate). Kept: lease Rs 25,000/acre/yr, yield 100 t/acre (ICAR APBN-1 is 105 to 119 t/acre in AP), harvest Rs 300/t, loading Rs 100/t, truck Rs 50/vehicle-km with 10 t payload. Trimmed to the TNAU/ICAR agronomy: establishment 7,500 to 4,000, manure/fertiliser 18,000 to 14,000, labour 12,000 to 10,000, misc 6,000 to 4,000 Rs/acre/yr (growing inputs Rs 43,500 to 32,000). The default buying price is the Rs 1,100/t market anchor, so scores do not change; the own-lease column and the book reconciliation use the new rates.

## Gas price and delivery payments (30 Nov 2026)

`src/price-stack.js`, returned as `economics().priceStack` and shown under Costs & commercial risk as "Gas price and delivery payments".

- Gas price: Rs 2,110/MMBtu x 0.04645 MMBtu/kg = Rs 98.01/kg (policy benchmark at 95% methane, excluding taxes and compression; billing depends on measured energy and the approved arrangement). The Rs 95.07/kg used in the margin is a modelling figure: the benchmark less the 3% quality and settlement allowance.
- Compression payments are separate income lines: cascade Rs 8, cascade-to-DCU Rs 8, CGD tie-in Rs 2 (GAIL schedule 1 Nov 2026 to 30 Apr 2027). The trunk Rs 2 is inferred from the CGD row. The plant's own compression electricity is a separate cost.
- Cascade transport payment is Rs/kg by one-way km (0 to 50 including 50; above 50 to 75 Rs 1.50; above 75 Rs 2.50), cascade only. The Rs 2,110 price does not stop at 50 km; above 75 km does not guarantee acceptance; the Rs 2 pipeline figure is not a transport tariff; the 75 km pipeline-assistance limit is separate.
- Policy-arithmetic totals (cascade Rs 106 / 107.50 / 108.50, CGD Rs 100) are shown as "if the agreement adopts them". Base case still includes the payments (user default 29 Nov), the downside excludes compression and keeps transport; all marked unverified under ACP. Scores unchanged.

### Base case at the full price; allowances in the downside only (30 Nov 2026, user instruction)

- Base = top line of a 100% successful project: gas price at the full ACP basis (Rs 98.01/kg) plus the compression and transport payments (cascade Rs 106 / 107.50 / 108.50, CGD Rs 100 when the agreement adopts them). No quality/settlement allowance and no buyer-credit allowance in the base margin, cash flow or score.
- Downside charges them once: benchmark less the 3% allowance, then the price shock (RSS-scaled), plus the 1% buyer-credit allowance, with the other downside shocks unchanged. The P90 cash-flow scenario inherits this through the downside flag. `economics().downside` returns `priceKg`, `allowPriceKg` and `creditKg`.
- `priceKg` is now the top-line price (equal to `grossPriceKg`). Scores rise slightly because the base margin is about Rs 3/kg higher; the downside margin is unchanged.

## screening-7.3j (30 Nov 2026): scores re-spread after the cost-base changes

After the full-price base case, Rs 5 cr/TPD EPC and the Rs 1,100/t Napier price, ordinary sites beat the 7.3d benchmarks, so Cost & margin factors and Napier feedstock saturated and nearly every site scored above 80. Re-pegged (library `economics_scale`, `procurement_score_scale`):

- Cost & margin: base margin 45% to 10% of price (100 to 0), downside 15% to -15%, delivery cost net of payments -Rs 6 to +Rs 3/kg, feedstock Rs 20 to 40/kg; power and capital unchanged.
- Napier feedstock: land factor 1 - exp(-coverage/1.5) (was /0.8); affordability window 20% to 35% of the gas price (was 22% to 50%); logistics reaches 0 at 40 road km (was 60). The walk-away distance in the Napier book now uses the same 35% limit.
- Synthetic spread on the same inputs: good site 76 (was 82+), mid site 63 (was 76), weak 28, poor 22; ideal synthetic site 85. Saved 7.3i sites show "reassess".

## screening-7.3k (30 Nov 2026): one route for offtake and economics

Compare-saved-sites showed Site 2 (trunk tap-off 0.84 km) with a Gas offtake score earned through the trunk but a Cost & margin score costed on cascade, because cascade had the highest margin (helped by the Rs 8/kg compression and Rs 1.50/kg transport payments, unverified under ACP). The strategic route is now the GAIL route that earns the offtake credit: trunk, then CGD DC unit, then cascade, first within reach (trunk 25 km, CGD 40 km) with a positive base margin. A confirmed offtake still fixes the contracted route. `strategicRoute().highestMargin` and `strategy.highestMarginRoute` keep the highest-margin alternative, shown as a note under the route table.

Synthetic pair at the saved-site tap-offs: Harini (10.2 km tap-off) 67, Penuganchiprolu (0.84 km) 73. Saved 7.3j sites show "reassess".
