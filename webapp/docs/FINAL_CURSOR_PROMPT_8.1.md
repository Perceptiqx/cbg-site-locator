# FINAL Cursor implementation prompt — CBG Atlas Model 8.1 (30 Nov 2026)

**Supersedes:** 7.4 Prompts 8–12, 8.0 Prompts 13–17 and `SITE_NETBACK_MODEL_8.md` wherever they differ.
**Handbook:** `docs/reference/GOBARdhan_Handbook_2026.pdf` (.txt alongside). Clause references below are `H<chapter>/<clause>`.

**How to run:** paste **PART A** at the start of every Cursor chat. Then run **B1 → B7 one at a time**. After each one: `npm test && npm run build`, a browser check at 16.887, 80.243 and at 16.912, 80.401, then commit.

---

## PART A — Context and rules (paste first, every time)

```
You are working on CBG Atlas (Vite + MapLibre + Vercel) in webapp/. Goal: rank any pinned site for a 12–20 TPD Napier-based CBG plant in AP/TG, and produce the sourcing and delivery plan for it.

Read first: AGENTS.md, docs/IMPLEMENTATION_STATUS.md, public/docs/ESTIMATION_MODEL.md, docs/FINAL_CURSOR_PROMPT_8.1.md (this file), docs/reference/GOBARdhan_Handbook_2026.txt, then src/sitescore.js, engine.js, estimation.js, procurement.js, napier-book.js, delivery-model.js, competition.js, cashflow.js, price-stack.js, assessment.js, public/data/feedstock_library.json.

Rules:
1. SAFE ROLLOUT: build Model 8.1 alongside the current screening-7.3k. Add a Settings toggle "Scoring model: 7.3k | 8.1 (beta)", default 7.3k. Switch the default to 8.1 only in B7, after calibration passes. Never delete 7.3k code until then.
2. NO MANUAL INPUTS REQUIRED. Every input is either (a) fetched by a script and stored as a dated snapshot, or (b) a generic default in feedstock_library.json. Every input is user-editable in an "Assumptions" panel (value, unit, source, date, status), with a Recalculate button. Overrides win and are saved per site.
3. Every constant lives in feedstock_library.json as { value, unit, source, clause?, status: verified|estimated|verify, asOf }. Handbook values cite the clause and use status verified. No magic numbers in code.
4. Unknowns are never zero and never optimistic: use the default with its low/high band.
5. Payments the handbook does not quantify (cascade transport compensation H6/3.2.3, compression charge H6/3.2.1) default to 0 in the score and base case. Show them as "upside" lines only.
6. Keep live concurrency at 2 upstream jobs per instance; respect the Vercel Hobby 12-function limit (extend existing functions rather than adding new ones). Heavy data is precomputed by scripts, not fetched per pin.
7. Each step: pure functions first, tests, then UI. All existing tests must pass. Bump SCORE_MODEL_VERSION to 8.1a … 8.1f per step. Saved older sites show "Older model — reassess".
8. Document formulas, values and sources in a new top section of ESTIMATION_MODEL.md and IMPLEMENTATION_STATUS.md each step.
9. Show me a plan (files, functions, tests) before editing.
```

---

## Handbook facts the model must use (status: verified)

| Ref | Fact | Model use |
|---|---|---|
| H6/3.2.1 | ACP ₹2,110/MMBtu ≈ ₹98/kg at 95% CH₄, excluding taxes **and compression charges** | Price P = ₹98/kg (0.04645 MMBtu/kg) |
| H6/3.3.4 | ACP minimum till 31 Mar 2036; reviewed every 12 months, may follow CPI | Flat to 2036 (CPI option off); afterwards the sync-price fallback (editable) |
| H6/3.2.2 | ACP paid at the custody transfer point: injection point at the plant (trunk cluster) or the **DCU injection point** (cascade to trunk) | Route definitions |
| H6/3.2.3 | Cascade transport to the CGD network is **separately compensated by the CGD entity**; no rate given | `cascadeTransportComp` default 0, upside line |
| H6/2.5, 2.6 | ACP includes a by-product incentive; producer must sell FOM; disposal cost is the producer's; MDA subsumed | No FOM revenue in base; disposal cost if unsold |
| H6/3.1.2–3.1.6, 3.1.7 | SCADA, online GC, interlock mandatory; buying third-party raw biogas makes the plant ACP-ineligible | Common capex item `acpMonitoringCapexLakh` (default 120, estimated) |
| H5/2.3.1 | Assured offtake up to 100% at the producer's option via CGD mapping or trunk clusters | v = 1 on firm routes |
| H5/4.3 | **CGD entity decides the delivery mode** in consultation with the producer | Cascade stations are auto-assigned: use radius averages |
| H5/5.1.1 | Primary GA plus adjacent (boundary-sharing) GAs | GA capacity = own + adjacent |
| H5/5.2.1–5.2.5 | Minimum intake = 50% of preceding-quarter average CNG-T + PNG-D; residual = intake − firm commitments | Station absorption and the CGD cap |
| H5/5.3.1 | Firm request ≤ min(DCQ, GA residual) | Cap on CGD and cascade routes only |
| H5/3.9, 7.1 | Trunk route is firm only, via a tripartite agreement with the Cluster Operator | v = 1 on trunk |
| H5 App I 1.6–1.7, 2.1 | TOP 90% of ANQ from year 2; SOP 50% of ACQ from year 2; producer penalty 10% of ACP on the shortfall; year-1 relief | Cash flow: SOP penalty if supply < 50% of DCQ |
| H7/4.1, 4.5 | Sub-I ₹1.25 Cr/TPD; tranches 25% at CTE (BG 48 months), 25% at first sale (BG 24 months), 50% after ≥ 3 months of operation and a **24-hour PLF test**: ≥ 75% full, 50–75% pro-rata, < 50% nil and BGs encashed | Aid timing and BG cost |
| H7/4.6.15, 4.6.25 | First sale within 18 months of in-principle approval; performance milestone within 18 months of first sale | Schedule risk flag |
| H7/5.2 | Sub-II: 50% of actual machinery cost, ≤ ₹0.75 Cr/TPD, reimbursed after CTO | Aid |
| H7/2.4 | Total capital assistance ≤ ₹30 Cr per project | Cap |
| H7/3.10–3.13 | Ineligible: ≥ 50% MSW/sewage; predominantly liquid or gaseous feed; any other central capital support for the plant | Eligibility checks |
| H7/6.1 | Aid is paid into the loan account when the loan ≥ aid | Reduces debt in the cash flow |
| H8/4.1.1, 4.1.5, 4.1.8 | CGD connectivity: the CGD entity lays the pipe (producer only with consent); FA 50%, capped at ₹50 L/km steel and ₹7.5 L/km MDPE; cost norm ₹1 Cr/km steel, ₹0.15 Cr/km MDPE; ≤ 75 km; commissioning 18 months | Route B cost and timing |
| H8/3.9 | CGD connectivity needs the plant at ≥ 25% physical progress and an active firm offtake agreement | Route B start |
| H8/5.1.1–5.1.5, 3.10 | Trunk clusters at **published injection points**; ≥ 2 plants, preferably ≥ 20 TPD; plants ≥ 25% built; considered where CGD connectivity is infeasible, inadequate or not optimal | Route A probability |
| H8/5.2, 5.4.2, 5.4.3 | **GAIL (Cluster Operator) builds, owns and operates** gathering pipelines, GGS, compression and injection; commissioning within 2 years of sanction | Route A: producer capex ≈ 0 |
| H8/5.3.3–5.3.4 | FA up to 75 km effective length per plant; beyond that the producer pays, or cascade-DCU is used | Route A excess-length cost |

> **Correction:** under the GOBARdhan cluster model the producer does **not** pay for the trunk spur within 75 km effective length. Distance to an injection point matters mainly through cluster **probability and timing**, not capex. The CGD pipeline route is normally built by the CGD entity with 50% FA.

---

## B1 — Data pipeline: fetch, store, refresh (8.1a)

```
Build scripts/data/ with one fetcher per dataset, a shared runner and a manifest. Output goes to public/data/snapshots/<dataset>.json (small) or public/data/grids/<dataset>/<tile>.json.gz (0.25° tiles over the AP+TG bbox 76.5–85.0E, 12.5–20.0N). manifest.json lists: dataset, source URL, licence, fetchedAt, records, checksum, status (ok/partial/stale). The app loads the last-good snapshot and never blocks on a fetch.

npm scripts: data:live (weekly), data:monthly, data:heavy (quarterly, run locally), data:all.
Add .github/workflows/data-refresh.yml running data:live weekly and data:monthly on the 1st, committing changed snapshots on a branch data/auto and opening a PR (no direct push to main).

Datasets:
1. gobardhan: public locator (existing refresh logic) → plants (TPD, status, feed text, GA, coords), injection points/IP-SV (published flag, tap-off flag, pipeline), GA intake/committed/residual TPD (all India). Weekly.
2. cgd_stations: Megha GIS (existing) + attempt automated adapters for BGL, Torrent, MNGL, AGP public locators (existing lists as fallback). Fields: id, name, operator, GA, type (CNG/mother/DBS/CGS), status, coords, precision. Weekly.
3. ga_station_absorption (derived): per GA, consumption_TPD ≈ 2 × minIntake_TPD (H5/5.2.2); absorbPerStation_kgDay = intakeTPD × 1000 / operationalStationsInGA, clamped to library band [300, 3000]; residualPerStation likewise from residual. Monthly.
4. settlements: OSM places (hamlet/village/town/city) + residential/industrial landuse polygons via the existing Overpass mirrors, AP+TG, tiled. Monthly.
5. buildings (heavy): Google Open Buildings v3 (public bucket, storage.googleapis.com/open-buildings-data/v3/…), filtered to confidence ≥ 0.7, aggregated to a 250 m building-count and footprint-share grid. GHSL built-up (JRC public COG) as fallback. Quarterly.
6. cropland_irrigation (heavy): ESA WorldCover cropland share per 250 m cell (existing source) + MODIS MOD13Q1 NDVI 250 m via Microsoft Planetary Computer STAC (anonymous SAS) for the last 2 years. Per cell: kharif peak (Aug–Oct) and rabi peak (Dec–Mar) NDVI; doubleCropped = both > 0.45 → irrigated proxy (0–1 share per 1 km cell). Quarterly.
7. waterways: OSM canals/rivers/drains (existing) + India-WRIS canal layers where public. Monthly.
8. power_assets: existing OSM + government GIS substations/lines; keep voltage, source and date. Monthly.
9. livestock: Livestock Census 2019 district totals (cattle and buffalo) via data.gov.in (server key) with a bundled CSV fallback → dairy density per km². Yearly.
10. flood, groundwater, soil, weather, routes: keep existing live endpoints; snapshot the last-good result per saved site.
11. policy: a generated JSON of handbook constants from the table in this file (clause-referenced). Edited by hand only when a new notification arrives.

UI: Settings → "Data & sources" lists the manifest with age badges and a "Refresh now" button for live datasets (existing /api/refresh extended), and links to the source.
Tests: each fetcher parses a stored fixture; manifest validation; the app works with all snapshots missing (falls back to defaults with status "estimated").
```

---

## B2 — Handbook-conform price, aid and contract terms (8.1b)

```
Implement the "Handbook facts" table in feedstock_library.json (status verified, clause field), and wire:
- Price: P = 98 ₹/kg (acp_gobardhan). acpEnd 2036-03-31; after it, postAcpPrice = sync_gail (editable). cpiIndexation false by default (editable).
- Compression charge and cascade transport compensation: default 0 (status verify); shown as upside rows in the price stack; used only in the "upside" scenario.
- Common capex additions: acpMonitoringCapexLakh 120 (SCADA, online GC, interlock; estimated).
- Capital aid per H7: subI = 1.25 × TPD; subII = min(0.5 × machineryCapex, 0.75 × TPD), paid after CTO; total ≤ 30. Tranche timing: T1 at CTE (construction month 2), T2 at first sale (COD), T3 at COD + 3 months + test, factor from the 24-hour PLF test (default 1.0; downside 0.8 using the H7 pro-rata rule). BG commission (library, 1.5%/yr) on T1 for its 48-month validity and on T2 for 24 months, until T3 is released. Aid goes to the loan account when loan ≥ aid (H7/6.1).
- Eligibility checks (gates): liquid/gaseous feed share > 50% → subI = subII = 0; MSW/sewage ≥ 50% → 0; "other central capital support" flag → 0.
- Contract terms in cashflow.js: DCQ = dcqShareOfCapacity (default 0.85, editable) × capacity. From year 2, if supplied < 50% of ACQ, SOP penalty = shortfall × 10% × ACP. TOP protects revenue down to 90% of ANQ on firm routes only.
- Tests: ₹98/kg; post-2036 months use the fallback price; PLF test 70% → 80% of T3 (H7 example); aid ≤ 30 Cr; liquid-feed gate; SOP penalty triggers at a supply of 45% of ACQ in year 2 and not in year 1.
```

---

## B3 — Offtake portfolio D per the handbook (8.1c)

```
Create src/offtake-portfolio.js. Four routes, each returns { c ₹/kg own cost ≥ 0, v sellable share, p probability, startMonthFromCod, rows, basis }.

A. Trunk cluster at a PUBLISHED injection point (gobardhan IP list, tap-off flag true):
   d = road km to the nearest published injection point (straight × detour if not routed).
   effectiveKm ≈ d + sharedLength/plants (if peers exist) — show it; if effectiveKm > 75: excessCost = (effectiveKm − 75) × costNormSteelCrKm (1.0) borne by the producer (H8/5.3.4), annualised.
   c_A = ownDeliveryCompressionKwhKg (default 0.05; GGS compression is GAIL's) × tariff + excessCost annuity/kg + metering O&M share.
   p_A = base(d) × clusterFactor × cgdAlternativeFactor
     base(d) = lin(d, 2 → 0.90, 35 → 0.20)
     clusterFactor: peers = registered plants (status-weighted: operational/under construction 1.0, planned 0.5) within clusterRadiusKm (default 25) of the same injection point; with own plant: ≥ 2 plants and ≥ 20 TPD → 1.0; ≥ 2 plants and < 20 TPD → 0.75; own plant only → 0.45
     cgdAlternativeFactor: 0.8 if route B is feasible and the GA residual covers the plant (H8/5.1.4: clusters are for where CGD is not feasible, inadequate or not optimal), else 1.0
   startMonthFromCod = clusterLeadMonths (default 24: agreements + DPR + PAB + 24-month build, minus overlap with plant construction; editable).
   v_A = 1 (firm, no GA cap).

B. CGD pipeline injection (CGD lays the pipe, H8/4.1.1):
   d = road km to the nearest CGS/steel-network proxy (city gate or mother station).
   c_B = injectionCompressionKwhKg (to 16–49 bar, default 0.12) × tariff + producerShareOfPipe (default 0; editable for "CGD unwilling": (1 − 0.5 FA) × min(d × 1.0 Cr, cost)) annualised.
   v_B = min(1, gaResidualOwnPlusAdjacent / plantTPD)      (H5/5.3.1)
   p_B = lin(d, 3 → 0.85, 40 → 0.15) × (residual ≥ 0.5 × plant ? 1 : 0.5)
   startMonthFromCod = 18 (H8/4.4.2) after 25% progress → default 12 after COD (editable).

C. Cascade to CGD stations — auto-assigned by the CGD (H5/4.3):
   absorb = ga_station_absorption.absorbPerStation for the pin's GA (fallback library default 1000 kg/day).
   N = ceil(Q / absorb). Take the operational CNG/DBS/mother stations of the primary and adjacent GAs within cascadeRadiusKm (core 25, extended 50).
   avgKm = mean road km of the N nearest (the CGD assigns, so use the radius average, not an optimised route); if fewer than N exist within 50 km, the remainder is unsold.
   c_C = (2 × avgKm × truckKmRate + tripFixedCost) / payloadKg + fleetAnnualCost / annualKg + (kWh/kg at 250 bar − kWh/kg at plant base) × tariff
   v_C = min(1, stationsAvailable × absorb / Q, gaResidual / plantTPD)
   p_C = 0.9; startMonthFromCod = 0.
   Show: stations in 25 km and 50 km, N needed, avg km, trips/day, vehicles.

D. Cascade to a DCU (custody at the DCU, H6/3.2.2):
   Candidates: published injection points with a DCU flag, GGS, mother stations; dcuCapacityKgDay default 5400 (2 bays × 2700, editable).
   c_D = same trucking formula with the DCU road km; v_D = min(1, dcuCapacity / Q); p_D = 0.75 if a DCU is listed, 0.35 otherwise (+6 months).

Combine over the ACP horizon (monthly, COD → 2036-03-31):
   interim (until a pipeline route starts) = fill Q from C and D by lowest c (cascade first if cheaper), v_I = min(1, Σ v·p), c_I cost-weighted.
   long-run = route with the highest p × (P − c) among A and B, active from its start month with probability p; otherwise the interim continues.
   unsold share u: sold on reasonable-endeavours terms at realisationFactor (default 0.5 of P), else lost.
   D = P − expected net realisation per kg produced (≥ 0). This is the single offtake number.
Tests: D increases monotonically with injection-point distance 1→10→24 km; a missing cluster peer lowers p_A; with an inadequate GA residual v_B and v_C drop; 6 stations within 10 km beat 15 stations at 40 km; stations are auto-assigned by radius average, not cost-sorted.
UI: Supply tab "Offtake portfolio": routes A–D with c, v, p, start; interim mix; long-run route; D in ₹/kg and ₹ Cr/yr.
```

---

## B4 — Napier sourcing plan and ceiling price (decides the feedstock score) (8.1d)

```
Create src/napier-sourcing.js. It replaces the satellite-share supply in procurement.js for Model 8.1 (keep 7.3k unchanged).

1. Sourcing units = villages. Build Voronoi/Thiessen catchments around OSM village/hamlet points within sourcingRadiusKm (default 25; also report 10, 15 and 20), clipped to the radius.
2. Per village catchment:
   cropland = WorldCover cropland acres (cropland_irrigation grid)
   built = settlement buffers (hamlet 0.2 km, village 0.5 km, town 1.5 km, city 3 km) ∪ Open Buildings footprint share > 10% cells ∪ residential/industrial landuse
   net = cropland − built − water/forest
   irrigatedShare = doubleCropped share (grid), with a canal ≤ 3 km bonus (+0.1, capped at 1)
   napierAcres = net × adoptionShare (default 2%, editable) × (0.5 + 0.5 × irrigatedShare) × switchFactor (crop competition) × dairyFactor (livestock density)
   tonnes = napierAcres × yield × (0.65 + 0.35 × irrigatedShare) / safetyFactor
   roadKm to the plant (/api/routes matrix, batched ≤ 25 per call, cached; straight × 1.35 fallback)
   deliveredPrice = exFarm + 2 × roadKm × farmTruckKmRate / farmPayloadT + loading     (exFarm from the napier_mill_price anchor, editable)
3. Competitors: registered plants with Napier or energy-crop feed (competition.js matching), status-weighted demand, take tonnes from each village by gravity (overlap / distance); exFarm × (1 + 0.5 × competedShare).
4. Ceiling (breakeven) price:
   P_max ₹/t = (P − D − E − W − S − C_cash − C_capital − targetMargin) × 1000 / (napierRatio / (1 − storageLoss))
   targetMargin default ₹0/kg (true breakeven); editable to e.g. ₹10/kg for a lender cushion.
   Compute it after B3/B5 values (single pass; feedstock is last).
5. Allocation: sort villages by deliveredPrice; take until required tonnes; only villages with price ≤ P_max count as dependable.
   dependable, shortfall (bought at 1.3 × P_max), averagePrice, marginalPrice, F ₹/kg CBG = averagePrice × ratio / 1000.
   headroom = (P_max − marginalPrice) / P_max.
6. Feedstock tile score (decides the feedstock part for now):
   coverage = dependable / required
   score = 100 × min(1, coverage / 1.5) × clamp(headroom / 0.30)        (1.5× dependable cover and 30% headroom score 100)
   Gates: coverage < 0.6 → critical; < 1.0 → material.
7. Outputs: village table (village, mandal, km, net acres, Napier acres, t/yr, competitor take, delivered ₹/t, within ceiling Y/N); map layer colouring village catchments by delivered price vs P_max; cost curve (₹/t vs cumulative t with the P_max line); walk-away km = the distance where deliveredPrice = P_max (replaces the budget-share walk-away in napier-book.js for 8.1).
Tests: a village buffer reduces net acres; a competing Napier plant 8 km away raises the price and lowers coverage; the same supply at ≤ 10 km gives lower F than at 20–25 km; a village priced above P_max is excluded; P_max falls when D rises.
```

---

## B5 — Power, water, site in ₹/kg (8.1e)

```
src/site-costs.js returns { valueKg, low, high, rows } for each:
E power = kWh/kg × energyTariff + kVA × demandCharge × 12 / annualKg
        + (lineKm × lineLakhKm + bayLakh − existingConnectionCredit) × CRF / annualKg
        + outageHrsYr(supply type: rural 11 kV 300, 33 kV 120, dedicated feeder 40; estimated) × averageKw × (dgInrKwh 22 − tariff) / annualKg
        existingKva ≥ required → line cost = loadEnhancementFeeLakh (default 0)
W water = (bores × boreCapex × CRF + pumping kWh(depth) × tariff × m³ + treatment ₹/m³ × m³) / annualKg
        + pFail(category: safe 0.10, semi-critical 0.25, critical 0.50, over-exploited 0.70; canal/river licence 0.05) × tankerShare 0.5 × tankerInrM3 60 × m³/kg
S site  = (landPrice + development lakh/acre × acres + approachRoadKm × roadLakhKm 40 − existingInfraCreditCr) × CRF / annualKg
        + approvalDelayMonths(state prior) × monthlyMargin / horizonKg
Defaults come from fetched data (power assets, groundwater, roads) and the library; land price default = district guideline-value prior (editable), acres = plant footprint prior (1.2 acre/TPD).
Tests: a site with existing 2,000 kVA, road and buildings has lower E and S than a bare plot needing 3 km of 33 kV and 1 km of road; critical groundwater raises W.
```

---

## B6 — Site Netback Margin M, the 8.1 score and the UI (8.1f)

```
src/netback.js:
  M = P − D − F − E − W − S − C      (₹/kg produced, levelised over COD → 2036-03-31 at the discount rate; C = common EPC capital recovery + O&M + labour + ACP monitoring)
  Low/high: each input's band → pessimistic deltas combined RSS → M_P10.
siteScore81():
  total = 100 × clamp((M − M0) / (M1 − M0)), M0 = 0, M1 = 35 (library netback_scale; do not tune)
  decisionScore = same with M_P10; compare and ranking use decisionScore
  tiles (explanation only): offtake lin(D, 0.5, 12), feedstock = B4 score, power lin(E, 7, 14), water lin(W, 0.05, 1.5), site lin(S, 1, 6)
  gates: setback, flood, title/protected, feedstock coverage < 0.6, no route with v·p ≥ 0.5, H7 eligibility
UI:
  Summary: netback waterfall P → D → F → E → W → S → C → M (₹/kg and ₹ Cr/yr), decision score with the planning range, top 3 risks.
  Supply: offtake portfolio (B3). Feedstock: village sourcing table, map layer and cost curve with P_max (B4).
  Compare: rank by decision score; D, F, E, W, S, M per site; Δ vs best; top 3 ₹/kg drivers.
  Assumptions panel (Part A rule 2) with Recalculate.
Investment case (cashflow.js): use P with the post-2036 fallback, the PLF prior (steady 0.75, ramp 0.40/0.55/0.65 by quarter, downside 0.55; source PNGRB Nov 2026: 210 functional plants at 44%), 12-month moratorium, DSCR test on repayment years (P90 avg ≥ 1.30, min ≥ 1.10), aid per B2, SOP penalty, post-tax option (25.17%, WDV 15% plant / 10% civil).
```

---

## B7 — Calibration, back-test, switch default (8.1 release)

```
1. test/calibration81.test.js with synthetic pins:
   ideal: published injection point 2 km with peers ≥ 20 TPD, 8 stations within 15 km, GA residual ≥ plant, villages with 2× dependable cover ≤ 12 km, safe water, existing 11 kV → decision score 75–90
   typical: injection point 15 km and no peers, stations 25–40 km, 1.2× cover, semi-critical water, 3 km to 33 kV → 45–65
   poor: injection point 35 km, stations > 50 km, competitor-heavy, critical water → ≤ 30
   Do not tune M0/M1 or library values to pass; report which input causes a miss.
2. scripts/backtest.mjs: score all GOBARdhan AP+TG registered plants at their coordinates with their TPD (Napier recipe only where the feed text matches; otherwise skip). Report the mean decision score of operational vs planned/registered plants, and the AUC. Write the results to docs/BACKTEST_8.1.md. This is a sanity check, not a tuning target.
3. Monotonicity audit: injection-point distance 1/5/10/20/35 km → D and M monotonic; village distance shifts → F monotonic.
4. Run Harini Textiles (Tirumalagiri) and Penuganchiprolu and any other saved sites; write the before/after table (7.3k vs 8.1) to IMPLEMENTATION_STATUS.md.
5. List every library value with status estimated/verify that moves M by > ₹1/kg (one-at-a-time low/high).
6. If 1–3 pass, set the default model to 8.1 and keep 7.3k selectable for one release.
```
