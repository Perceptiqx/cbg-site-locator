# Model 8.1 phased offtake and Excel costing (3 December 2026)

Model 8.1 only. **Default commercial path** is interim cascade then pipeline: sell by cascade to any nearby CGD network from commissioning for about 6–12 months (`interim_injection_81`, mid 9 months), then inject; after injection there is no cascade haul. Cost drivers are spur laying to the nearest injection (₹1 Cr/km steel), injection skid (₹2.5 Cr), compression payments (₹8/kg cascade, ₹2/kg pipeline) and firm GAIL offtake credit — not pipeline lay duration. Costing priors come from the Marga 15 TPD Napier CBG Financial Model (`offtake_costing_81`). **CGD scope:** any nearby city gate, not only the primary GA. **GA residual** does not cap offtake credit under 8.1 (`capByGaResidual81` empty); residuals remain informational. **Prices:** ACP ₹2,110/MMBtu in the base case; downside realisation cannot sit above the GAIL sync price ₹1,478/MMBtu. **Cascade road km:** volume-weighted outlet plan; a short routed trip shrinks toward detour 1.35 so one near station does not set far outlets. Forever-route portfolio weights remain a Settings what-if, not the default score basis.

# Model 8.1 cow-dung sources, census density and water counted once (1 December 2026)

Model 8.1 only. **Cow dung:** goshalas, dairy farms and cattle sheds mapped in OpenStreetMap inside the supply radius estimate a cow-dung supply: herd (prior 100 / 40 / 15 head, or a tagged capacity) x dung per head (cattle 10 kg/day, buffalo 15) x collectable share x the share the owner would supply. All of these except the dung per head are planning priors; OSM never records a herd, mapped sites are a floor, and a site is not a supply agreement. Dung counts in the score only when the feedstock mix gives it a share; with no mapped site it stays unresolved. About 50 t of dung make 1 t of CBG, so a 100-head goshala supports roughly 0.007 TPD. **Bovine density:** the district figure from the Livestock Census snapshot, where the district has both a head count and an area, lowers Napier switching. **Water:** the zone water score is used for usable acres, yield and the irrigation criterion, and no longer again in seasonality or the supply bottleneck.

# Model 8.1 CGD connectivity aid and land accounting (1 December 2026)

Under `8.1 (beta)` only. The CGD spur gets 50% connectivity financial assistance (H8/4.1.5, 4.1.8) on the pipe only, capped at ₹50 lakh/km (steel norm ₹1 cr/km) and limited to 75 km. Trunk spurs are not aided in the model. Cascade outlets use the general CGD station absorption (1,000 kg/day per CNG station, 2,000 per mother station).

Candidate Napier land is cultivated agricultural land only. Inside the catchment radius the land-cover map is split into cropland, built area (buildings, roads, industry), water, trees, and rangeland plus bare ground; all but cropland are removed. Roads, tracks, canals, bunds, farmsteads, small industrial plots and fallow inside crop pixels are removed with planning priors (5% sub-pixel loss, 85% cultivated share; pessimistic 10% and 70%, optimistic 3% and 95%), then 5% of the cultivated land is taken as procurable. The feedstock uncertainty band is the Napier score recomputed with land at the pessimistic and optimistic accounting. When land cover is unavailable the accounting uses a cropland prior (35% of the circle, range 10–60%) and the whole band is counted as unresolved. The two land priors are estimates, not measurements.

# Model 8.1 cascade transport payment (30 November 2026)

Under `8.1 (beta)` the cascade transport payment (₹0 up to 50 km, ₹1.50 above 50 up to 75 km, ₹2.50 above 75 km, one-way road km; unverified under ACP) is credited per outlet distance band instead of one slab at the volume-weighted distance. Outlets are searched out to 100 km road; when stations nearer than 50 km cannot absorb the output, the rest goes to farther stations, pays haul opex for the longer distance and earns the slab. The outlet plan shows the average haul cost per kg and per one-way km. Under `7.3k` the single-slab calculation is unchanged.

# Model 8.1 route portfolio (30 November 2026)

Under the `8.1 (beta)` toggle, Cost & margin and Gas offtake & route access no longer assume one delivery route. Nobody publishes the probability that GAIL or the CGD entity assigns a plant to trunk injection, a CGD DC unit or cascade to a station (the CGD entity chooses the delivery mode, handbook cl. 3.2 vi, 4.3), so every feasible route is valued with relative weights from `route_portfolio` in `feedstock_library.json` (equal by default, editable in Settings). Base margin and the GAIL offtake credit are the weighted mean over feasible routes (trunk within 25 km, CGD within 40 km, cascade; each with a positive base margin); the downside margin is the worst feasible route; the GA-residual cap applies to the CGD and cascade members; pipeline access is the route-weighted mean of trunk and CGD access. The gas price is ₹2,110/MMBtu (about ₹98/kg) on every route; route payments (cascade ₹8/kg, CGD ₹2/kg, trunk ₹2/kg inferred) are unverified under ACP and the base case keeps them. `7.3k` still uses the single GAIL route (trunk, then CGD, then cascade).

# Model 8.1a: Data pipeline, manifest & safe rollout (30 November 2026)

Model 8.1 is rolled out alongside `screening-7.3k` behind a Settings toggle (**Scoring model: 7.3k | 8.1 (beta)**, default `7.3k` until B7 calibration passes). Version identifier: `8.1a` (`MODEL_81_VERSION` in `src/config/scoring-mode.js`, while `SCORE_MODEL_VERSION` remains `screening-7.3k` until B7). Saved snapshots from a different model version show `"Older model — reassess"`.

**Constants (`public/data/feedstock_library.json`):** every constant carries `{ value, unit, source, clause?, status: verified|estimated|verify, asOf }`. Added spatial grid parameters (`aptg_grid_bbox` `[76.5, 12.5, 85.0, 20.0]`, `aptg_tile_deg` `0.25°`, `grid_cell_m` `250 m / 1,000 m`), filter/freshness thresholds (`buildings_min_confidence` `0.7`, `cropland_ndvi_threshold` `0.45`, `snapshot_stale_days`), `ga_station_absorption_band` (`[300, 3000]` kg/day, fallback `1,000`, `consumptionMultiplier` `2` per H5/5.2.2), and clause-verified `handbook_policy_2026`.

**Data pipeline (`scripts/data/`):**
- **Snapshots (`public/data/snapshots/<dataset>.json`):** `gobardhan` (weekly, all-India plants/IP-SVs/GAs), `cgd_stations` (weekly, Megha GIS + BGL/Torrent/MNGL/AGP adapters with curated fallback), `ga_station_absorption` (monthly derived: `consumption_TPD = 2 × minIntake_TPD` per H5/5.2.2; `absorbPerStation_kgDay = clamp(intakeTPD × 1000 / operationalStationsInGA, 300, 3000)` and `residualPerStation` likewise), `livestock` (yearly, DAHD 2019 district totals via `data.gov.in` + bundled CSV fallback), `policy` (generated from verified handbook constants).
- **0.25° Gzipped Tiles (`public/data/grids/<dataset>/<tile>.json.gz`):** `settlements` (monthly OSM places + residential/industrial landuse), `buildings` (quarterly Google Open Buildings v3 `confidence >= 0.7` aggregated to 250 m count & footprint share; GHSL JRC COG fallback), `cropland_irrigation` (quarterly ESA WorldCover 250 m cropland + MODIS MOD13Q1 250 m kharif Aug–Oct / rabi Dec–Mar NDVI > 0.45 → 1 km double-cropped irrigated proxy), `waterways` (monthly OSM + India-WRIS canals), `power_assets` (monthly OSM + APIIC/TGRAC substations & lines retaining `voltage_kv`, `source`, `sourceDate`).
- **Live per-pin snapshots:** `flood`, `groundwater`, `soil`, `weather`, `routes` keep live endpoints (`api/`), bounded at 2 concurrent upstream jobs per instance and 12 Vercel Hobby functions total, and persist per saved site (`site.liveSnapshots`) for instant non-blocking hydration on reopen.
- **Manifest & fallback:** `public/data/manifest.json` records `{ dataset, sourceUrl, licence, fetchedAt, records, checksum, status }` (`ok | partial | stale`). Browser loader (`src/live/snapshots.js`) never blocks on fetch and falls back cleanly to `feedstock_library.json` defaults with `status: 'estimated'` when snapshots are missing.

# Model 7.3h (30 November 2026)

Napier is priced at ₹1,100/t delivered within 15–20 km (`napier_mill_price`, user decision) unless farm cost inputs are entered. The downside combines price, feed, power and yield shocks as root-sum-square and keeps the cascade transport payment. Promoter equity is tested only when entered. Opex priors (`opex_priors`): staff 15 + 1.25 × TPD at ₹4.3 lakh, maintenance 4% of EPC, insurance 0.3% of EPC plus ₹2 lakh/TPD consumables.

# Model 7.3e–g: GAIL offtake by route (29 November 2026)

GAIL is the buyer on every route (user rule). The offtake route is the first of trunk tap-off (≤ 25 km), CGD network injection through a DC unit (city gate ≤ 40 km) and cascade that is within reach and has a positive base margin. The "GAIL offtake quantity" factor (25% of Gas offtake & route access) credits 100% on every route (`gail_offtake` in `feedstock_library.json`, 7.3f): per the GOBARdhan handbook, firm offtake on the trunk and CGD routes, including cascade delivery chosen by the CGD entity, is a Tripartite Agreement with GAIL as Synchro Operator and payer (cl. 2.3.1, 3.2 vi, 4.2, 4.3, 7.1, 8.3.2). On the CGD and cascade routes the credit is multiplied by min(1, residual intake summed over the pin's GA and adjacent GAs / plant TPD) per handbook cl. 5.3.1 (7.3g); adjacent GAs are approximated by the GAs of registered plants and gas stations within 60 km. Trunk is uncapped. Unknown GA capacity on a CGD route is unresolved. An entered quantity overrides the default.

# Model 7.3d: Cost & margin benchmarks (29 November 2026)

Each Cost & margin element scores linearly between two library endpoints in `economics_scale` (`feedstock_library.json`): base margin 25% of net price = 100, 0% = 0; downside margin +5% = 100, −30% = 0; delivery ₹0.5/kg = 100, ₹10/kg = 0; feedstock ₹30/kg = 100, ₹70/kg = 0; electricity ₹6/kg = 100, ₹12/kg = 0; plant and connection capital ₹18/kg = 100, ₹35/kg = 0. The margin, downside and capital endpoints were re-pegged from the 7.2 values (40%; +20%/−20%; ₹10–20/kg), which no site could reach on the 7.3 cost base. Endpoints are judgement (status estimated), not market data.

# Model 7.3c: monthly investment case (29 November 2026)

`src/cashflow.js` is a pre-tax monthly cash flow over the project life (15 years) after a 12-month build. Constants are in `cashflow`, `bank_guarantee` and `available_equity_share`.

**Construction and operations**
- **Construction:** capital (plant, power, water and pipeline when the route needs it) is drawn 20/30/30/20% by quarter. Debt is drawn pro rata, with interest during construction capitalised. The aid share of each draw is funded from aid already received, otherwise by a bridge loan at interest + 1%.
- **Operations:**
  - Output ramps 50/70/85% over the first three quarters, then runs at planned utilisation.
  - Revenue = kg × net price + manure.
  - Costs:
    - Fixed: labour, maintenance, other and demand charges.
    - Per kg: energy, water, delivery and credit allowance.
    - Feed and disposal: scale with throughput.
  - Working capital: receivables at buyer payment days; feed inventory at buffer days; payables at farmer payment days. Working capital is released in the last month.

**Aid, guarantee and debt**
- **Central assistance:** tranches 25/25/50% at COD−6, COD and COD+12. The final tranche scales with the first-year plant load factor (full at ≥ 75%, zero at ≤ 50%). Tranches received before the final release are under a bank guarantee: 1.5%/yr fee and a 10% cash margin, returned at release (status verify). Any bridge left when the final tranche lands is repaid by equity.
- **State incentive:** monthly over its payout years (5).
- **Debt:** sized on capital less aid × debt share, plus capitalised interest. 6-month interest-only moratorium after COD, then equal principal over the remaining loan term.

**Outputs, scenarios and decision**
- **Outputs:**
  - Project and equity IRR (monthly, annualised) and NPV at 12%.
  - Minimum and average DSCR by operating year (CFADS ÷ interest + principal).
  - Peak cumulative equity and payback from build start.
  - Break-even feed price and steady utilisation at equity NPV 0.
- **Scenarios:**
  - Base.
  - Downside: price −10%, feed and power +20%, yield −15%, pipeline 6 months late, no delivery payments, no state incentive.
  - ACP not active (sync price).
  - Subsidy delayed 12 months.
  - No FOM sales, with all digestate disposed at ₹150/t.
  - P90: downside + subsidy delay + no FOM. ACP not active is shown separately.
- **Decision:** "Bankable on screening" only if the P90 minimum DSCR ≥ 1.2 and base peak equity ≤ available equity. Available equity defaults to 15% of plant capital plus land (10–25%); enter the real figure.
- **Ranking:** saved sites are ranked by base equity NPV in Compare.

**Limits:** pre-tax, with no depreciation, MAT or GST timing. No major-overhaul reserve. Debt is not re-sized for the ramp-up. P90 is a combined stress, not a statistical percentile.

**MLV-7 (16.887, 80.243), 15 TPD, cascade:** project IRR 23.5%, equity IRR 38.5%, equity NPV ₹59.8 Cr, minimum DSCR 1.24 (ramp year), peak equity ₹28.7 Cr, payback 3.9 years. ACP not active: NPV −₹0.7 Cr. P90: NPV −₹78.2 Cr, minimum DSCR −0.78. Break-evens: feed ₹2,384/t (now ₹1,618/t), utilisation 61%. Result: not bankable on screening (P90 DSCR, and equity above the 15% prior).

# Model 7.3b: feedstock competition, offtake firmness, flood gate, digestate and downside (29 November 2026)

## B1. Feedstock competition from registered plants (`src/competition.js`)

Registered GOBARdhan plants (`plants.geojson`: TPD, status, feedstock code) now reduce available feedstock. Your own registration is excluded once selected (`ownPlantId`).

```
competingT(feed) = Σ plants  TPD × t per TPD(feed) × operating days × statusWeight × feedMatch × lensOverlap(R_supply, 25 km, d)
autoPct(feed)    = min(60, 100 × competingT / gross supply(feed))
applied(feed)    = max(your competition entry, autoPct(feed))
```

- **Status weight:** operational and commissioned 1.0, under construction 0.7, planned, registered or unknown 0.3.
- **Feed match** (regular expressions in `competitor_feed_keywords`):
  - 1 when the code matches the feed and 0 when it states another feed.
  - 0.5 when the code is missing or generic (`OTHERS`, `MIXED`).
  - The portal uses coarse codes. Napier projects (including Harivi) are registered as `OTHERS`, so they count at 0.5. `AGR RES` competes for paddy straw, maize stover and cane trash, not Napier.
- **Overlap:** the circle–circle intersection area as a share of our supply circle. Each competitor is assumed to buy within 25 km.
- **Gross supply:**
  - Napier: catchment supply before reserve and competition, from a procurement run with zero competition. Procurement then re-runs with the allocation.
  - Other feeds: only when quantified (an override or confirmed evidence); otherwise "not calculable" and the feed stays unresolved.
- **Per feed:** `competingByFeed[feed]` replaces the single global allocation in `supplyPlan`, `suggestMix`, `procurementPlan` and the non-Napier coverage. The global input remains the fallback and is shown as the highest automatic value.
- **Dairy fodder:** optional district bovine density (Livestock Census 2019). Napier switching × clamp(1 − density/400, 0.6, 1); no adjustment when not entered.
- **Double role:** the same plants still raise "GAIL cluster potential" in Gas offtake (unchanged); the basis text says so.
- **UI:** Supply → land and procurement → "Competing plants" lists each plant's distance, TPD, status weight, feed match, overlap and t/yr, plus the resulting % per feed.
- **Constants** (status estimated): `competitor_radius_km` 25, `max_competition_pct` 60, `competitor_status_weights`, `competitor_feed_keywords`, `dairy_fodder_competition`.
- **MLV-7 (16.887, 80.243):** 10 plants overlap. Napier competition is 21,775 t/yr against 1.39 Mt/yr gross = 1.6%, so the score is unchanged at 68.

## B2. Offtake firmness and the GA residual information flag

- **Input:** `offtakeArrangement` = `none` (default), `reasonable_endeavours` or `firm`, set next to buyer-accepted TPD under Evidence. Changing route resets it.
- **Accepted buyer quantity factor** (inside Gas offtake; no weight change):
  - No quantity entered: unresolved, value 0.5 with a 0–1 band, under any arrangement.
  - `none` with a quantity: value = accepted share (unchanged from 7.2).
  - `reasonable_endeavours`: value = `reasonable_endeavours_factor` (0.4, estimated) × accepted share, known.
  - `firm`: value = accepted share, known.
  - "(confirmed)" still requires the written offtake confirmation.
- **GA residual information flag:** shown when the mapped GA residual < TPD × utilisation. It reads "Mapped GA residual r TPD is below planned output o TPD. Check adjacent GA, trunk cluster or cascade outlets before relying on this GA." It appears under "Information" in the Summary card. It is returned as `decision.flags` and is not used in the score, range, gates, constraints or verdict; a test checks that residual 0 against 100 changes only the flags.
- **MLV-7, 15 TPD at 100%:** GA 5.06 residual 13.92 < 15, so the flag shows and the score stays 68. With 15 TPD accepted: 71 with no arrangement or firm, 68 under reasonable endeavours.

## B3. Flood and drainage gate (`api/_lib/flood.js`, served as `/api/landcover?kind=flood` to stay within the Vercel 12-function limit)

- **Sources** (no account):
  - JRC Global Surface Water occurrence 1984–2021, 30 m: a cloud-optimised GeoTIFF via the Microsoft Planetary Computer STAC with an anonymous token.
  - Copernicus GLO-30 DEM: a public cloud-optimised GeoTIFF on AWS.
  - Only a window around the pin is read, using HTTP range requests.
- **Server behaviour:**
  - At most two upstream operations at a time (`upstream()`), with a 55 s request budget.
  - Complete results are cached for 30 days; partial results for 15 minutes.
  - When a later fetch is incomplete, the last complete result is returned and flagged `stale`.
- **Outputs:**
  - `occurrencePct`: occurrence at the pin.
  - `maxOccurrence500m`: highest occurrence within `bufferM` (500 m).
  - `hand`: pin elevation minus the lowest mapped-water cell (occurrence ≥ 25%) within 2 km; if there is none, the lowest DEM cell is used.
  - Also `drainDistanceKm`, `drainBasis`, `pinElevM`, `sources[]`, `asOf`, `ok` and `partial`.
  - HAND here is a screening proxy (the DEM is a surface model and no flow routing is done), not a flood-return-period result.
- **Gate** (`floodGate` in `sitescore.js`, constants in `flood_gate`, status estimated):
  - Fail if occurrence > 10% or HAND < 2 m.
  - Review if HAND is 2–5 m or the 500 m maximum is > 10%. Review shows as a material constraint.
  - Pass only when both occurrence and HAND are known. Missing or partial data stays "Flood check pending", never pass.
  - A field check of pass or fail (Evidence → Flood, drainage, slope and access) overrides the screen; both values are shown.
  - The gate never changes the score points.
- **Results:**
  - MLV-7 (16.887, 80.243): occurrence 0%, 500 m maximum 6%, HAND 4.7 m to mapped water 1.5 km away → review.
  - Dendukuru (16.912, 80.401): HAND 13.5 m → pass.
- **Not built:** the optional map layer for surface-water occurrence.

## B4. Digestate and FOM market (`digestateBalance` in `engine.js`)

```
digestate t/yr  = Σ feed net t/yr × massFactor(feed) × utilisation       massFactor: default 0.6, napier 0.55, cattle_dung 0.8
FOM demand t/yr = cropland acres within 30 km × 2 t/acre/yr × 5% uptake
coverage        = FOM demand / digestate
disposal ₹/kg   = (1 − coverage) × digestate × ₹150/t ÷ annual kg        only when coverage < 1
```

- **Cropland prior `fomAgriAcres`:** satellite cropland (WorldCover class 40) interpolated between the 25 and 50 km rings to 30 km, range ±30%. Without land cover, 35% of the 30 km circle (10–60%).
- **Disposal cost:** its own Costs row, "Digestate disposal (beyond local FOM demand)", included in the full cost and base margin. Coverage below 1 adds a material constraint. Unknown cropland leaves coverage unresolved with no cost.
- **Constants** (all estimated): `digestate_mass_factor`, `fom_market`, `fom_cropland_share_prior`, `digestate_disposal_inr_per_t`.

## B5. Downside case

```
downside = net price × (1 − 10%) + manure − (full cost + feed × 20% + power × 20%)
           − fixed cost/kg × (1/0.85 − 1)                                   yield −15%
           − delivery payments
           − max(0, gross cascade − gross pipeline ₹/kg) × 6/12 ÷ project years × pipeline share
```

- **Fixed cost/kg** = annualised plant, power, water and pipeline capital, labour, maintenance, other and demand charges.
- **Gross route costs** exclude compression/transport payments.
- **Pipeline delay:** cascade has no delay cost.
- **Config:** `downside {price −0.10, feed 0.20, power 0.20, yield −0.15, pipelineDelayMonths 6}` (estimated). Every downside label is generated from it (`DOWNSIDE_TEXT`).
- **MLV-7:** base margin ₹17.00 → ₹16.81/kg (89% FOM coverage, disposal ₹0.19/kg); downside −₹14.90 → −₹21.05/kg. Score unchanged at 68.

# Model 7.3a: price basis, delivery payments, capital prior and capital assistance (29 November 2026)

**Why it changed.** Four input errors partly offset each other in 7.2 (see `docs/SCORING_REVIEW_7.3.md` §3): the gas price per kg was overstated, the plant capital prior was about half the real figure, and capital assistance and compression/transport payments were missing. They are fixed together. Part weights (30/25/25/12/8) are unchanged and no weighted part was added. GA residual still has no effect on score, gates, constraints or verdict. Every constant below is in `public/data/feedstock_library.json` with value, unit, source, confidence and status, read through `src/config/model-config.js`.

**A1. Price scheme.** `priceKg = scheme.inrPerMmbtu × scheme.mmbtuPerKg`.

| Scheme | ₹/MMBtu | MMBtu/kg | ₹/kg gross | Status |
| --- | --- | --- | --- | --- |
| GOBARdhan administered price (ACP), default | 2,110 | 0.04645 | 98.0 | verified (GOBARdhan guidelines 2026, 95% CH₄, excl. taxes and compression) |
| GAIL CBG–CGD synchronisation ("ACP not active") | 1,478 | 0.05237 | 77.4 | verified, valid to 30 Apr 2027 |

- 7.2 applied 2,110 to the synchronisation energy basis (0.05237), giving ₹110.5/kg. Saved inputs with exactly that pair and no user override are migrated to the selected scheme and flagged "price basis corrected" in Costs.
- A price or energy basis typed by the user is kept. A value that still equals the scheme it was derived from follows a scheme change.
- Costs → Project cost has a price-scheme select. Sensitivity adds an "ACP not active (sync price)" row.

**A2. Delivery payments by route** (`deliveryCredit` in `src/delivery-model.js`; status **verify**: applicability under ACP is unconfirmed).

`credit(route) = compressionPay[route] + (route = cascade ? transportPay(one-way road km) : 0)`

- Compression pay: cascade ₹8/kg, DCU ₹8/kg, CGD ₹2/kg, trunk ₹2/kg.
- Transport bands (cascade only): ₹0 up to 50 km, ₹1.5/kg up to 75 km, ₹2.5/kg beyond. The cascade distance is the volume-weighted outlet distance from the outlet plan.
- Each route carries its own credit in the route comparison (cascade, CGD and trunk separately). The interim mode is weighted by its cascade days. A user-entered `deliveryCreditKg` replaces the modelled credit on every route.
- Base case: delivery cost is net of the credit. **Downside: the credit is excluded** (`downside = 0.9 × net price + manure − (cost + 0.2 × feed + 0.2 × power) − credit`).
- Effect: cascade gains ₹6/kg over a pipeline route, so cascade can now be the best route even beside a tap-off. At the MLV-7 pin, cascade (₹17.01/kg) and trunk (₹16.59/kg) are within ₹0.5/kg. If the ₹8/kg is not paid under ACP, the trunk is clearly better.

**A3. Plant capital prior by feed mix** (`plantCapexPrior` in `src/estimation.js`).

`crPerTpd = Σ gasShare_i × capex_inr_cr_per_tpd[feed_i or default]`; `plantCapexCr = TPD × crPerTpd`; range ×0.8 to ×1.25.

- Library values: Napier ₹6.5 cr/TPD, paddy straw ₹6.5 cr/TPD, default ₹5.0 cr/TPD (CSE 2026). 15 TPD Napier = ₹97.5 cr (7.2 used ₹45 cr).
- Maintenance stays 2% of plant capital a year. A user-entered capital still wins.

**A4. Capital assistance and state incentive** (`capitalAid` in `src/engine.js`; status **verify**).

```
eligibleTpd     = liquid-feed gas share > 50% ? 0 : TPD                    (POME is marked liquid)
mainAid         = 1.25 × eligibleTpd
machineryAid    = min(0.5 × machineryCapexCr, 0.75 × eligibleTpd)            machinery prior 10% of plant capital (estimated)
central         = min(mainAid + machineryAid, 30)                          ₹ crore
finalFactor     = PLF ≥ 75% → 1; PLF ≤ 50% → 0; otherwise (PLF − 50%) / 25%
centralReceived = central × (0.25 + 0.25 + 0.50 × finalFactor)            tranches at COD − 6, COD, COD + subsidyDelayMonths (12)
stateAnnual     = min(0.20 × (plant + land capital), 1.0 × TPD) / 5        AP needs ≥ 10 TPD; unknown state counts nothing
```

- **Central assistance changes financing only**: debt = (project capital − aid) × debt share, so it affects DSCR, peak equity (upfront − debt − aid), net funding, and the bridge (the tranche due after COD, funded by a bridge loan until received). An entered grant replaces the modelled aid. The score's plant-capital factor stays on **gross** capital, because central aid is the same at every site.
- **The state incentive enters the base margin** because it differs by state: `stateCreditKg = stateAnnual × crf(r, years) / crf(r, 5) × 10⁷ / annual kg`, i.e. its present value over five payout years spread over the capital-recovery period. The downside excludes it. DSCR excludes it.
- At 15 TPD Napier in AP: central ₹23.63 cr (₹18.75 main + ₹4.88 machinery); state ₹3 cr/yr for 5 years = +₹3.02/kg at 10% over 15 years.

**Effect (15 TPD Napier).** Review §5 estimate against the browser check at 16.887, 80.243 (MLV-7, live sources):

| Change | Review estimate | 7.3a at MLV-7 |
| --- | --- | --- |
| A1 price basis (₹110.5 → ₹98 gross) | −₹12.1/kg net | −₹12.1/kg net (₹95.07 net) |
| A3 capital ₹45 cr → ₹97.5 cr | −₹10 to −₹14/kg | plant capital recovery ₹26.75/kg |
| A2 payments (trunk ₹2; cascade ₹8–9.5) | +₹2/kg | trunk +₹2, cascade +₹9.50 |
| A4 state incentive | ≈ +₹1/kg | +₹3.02/kg (AP) |
| **Margin, best route** | ≈ ₹16–20/kg | **₹17.01/kg** (cascade; trunk ₹16.59) vs ₹39.35/kg in 7.2 |
| Score | — | 68 (7.2: 77); downside −₹14.88/kg is a material constraint |

At the synchronisation price, the same pin's base margin is −₹2.78/kg. Saved sites from 7.2 show "Older model — reassess" until reopened and saved.

**Limits.** Payment applicability, aid tranches and the PLF test, and the state-incentive terms are marked **verify** in the library; check them against the GOBARdhan handbook, the GAIL table and the state portals. A monthly cash flow with tranche dates, bridge interest and BG charges comes in 7.3c.

# Model 7.2: strategic site score (29 November 2026)

**Why it changed.** In 7.1, delivery cost entered the score only as a share of the ₹107/kg gas price (0–25%), so ₹1/kg and ₹4/kg deliveries both looked cheap. Napier feedstock (35%) and inputs that take the same value at every site (unresolved buyer quantity, pressure, timing) dominated. A site 1.6 km from a tap-off and one 10 km away were one point apart, although the trunk-route margin differs by about ₹3/kg (about ₹1.5 cr a year at 15 TPD).

**Weights.** Cost & margin 30%, Gas offtake & route access 25%, Feedstock & land 25%, Plant water 12%, Power access 8%. Offtake and feedstock remain equal. GA residual still contributes nothing. Manual mode (no automatic estimates) keeps the 35/35/20/10 legacy weights.

**Route basis.** For each pin the app calculates full economics on all three routes (cascade, CGD and trunk), each with its own distance, works, lead time and compression load. Cost & margin uses the route with the highest base margin. When buyer offtake is confirmed, it uses the confirmed route instead. Your selected route is unchanged and still drives the main cost breakdown. Costs → "Cost & margin score by route" shows all three.

**Cost & margin factors (benchmark scoring 100 → 0):**

| Factor | Weight | 100 | 0 |
| --- | --- | --- | --- |
| Base margin on best route, % of net price | 35% | 40% | 0% |
| Downside margin (price −10%, feedstock and power +20%) | 15% | +20% | −20% |
| Delivery cost-to-serve, ₹/kg | 20% | ₹0.5 | ₹10 |
| Feedstock, ₹/kg CBG | 15% | ₹30 | ₹70 |
| Electricity, ₹/kg | 7% | ₹6 | ₹12 |
| Plant, land and connection capital recovery, ₹/kg | 8% | ₹10 | ₹20 |

Scoring is linear between the two values. A factor that cannot be calculated is unresolved (midpoint 50, band 0–100), never zero. The benchmarks are screening scales, chosen so typical AP/TG planning values (margin ₹30–40/kg, cascade ₹5–8/kg, spur ₹1–5/kg, Napier ₹35–45/kg) fall inside the range rather than all scoring 100. They are not market or bank thresholds.

**Gas offtake & route access factors:**

| Factor | Weight | Scale |
| --- | --- | --- |
| Pipeline injection access | 30% | Best of trunk tap-off (1 km = 100, 25 km = 0) and CGD city gate (2 km = 85, 40 km = 0; CGD volume is limited by local demand) |
| Accepted buyer quantity | 25% | Entered/confirmed share; unresolved 0.5 when absent |
| Cascade market depth | 15% | (1 − share with no outlet within 100 km) × volume-weighted road km (15 km = 100, 80 km = 0) |
| Commissioning timing, best route | 10% | Cascade 90; pipeline 6 months = 100, 30 months = 0 |
| GAIL cluster potential | 10% | Registered plants within 25 km of the nearest tap-off: 1+ plants with combined capacity of 20 TPD or more = 100, 1+ below 20 TPD = 60, none = 25, tap-off beyond 25 km = 0. Proximity is not approved membership, and nearby plants may compete for feedstock. |
| Pressure and quality requirements | 10% | Confirmed 100; cascade 80; pipeline 50 until operator specification |

Delivery cost moved out of offtake and into Cost & margin, so it is counted once.

**Effect (15 TPD, live sources, browser check).** Site near MLV-7 (1.6 km from the tap-off): 77, with Cost & margin 86 (trunk, ₹39.35/kg margin, ₹1.10/kg delivery) and Offtake 68. Site near Harini Textiles (10.3 km from the tap-off): 71, with Cost & margin 76 (trunk, ₹36.30/kg, ₹4.17/kg) and Offtake 54. Feedstock, water and power were scored independently at each pin. In tests with identical feedstock, water and power, sites with the tap-off at 1.5, 10.3 and 25 km score 77, 71 and 67.

**Saved sites** from 7.1 show "Older model — reassess" until reopened and saved. The compare table adds each part score, the score-basis route and its margin.

# Model 7.1: delivery distances by route (29 November 2026)

**Cascade.** A single CNG outlet cannot absorb a whole plant's output, so the model shares the daily output across the nearest operational outlets.

- **Absorption per outlet (planning value):**
  - CNG station: 1,000 kg/day (range 500–1,500). For reference, BGL's AP/TG stations averaged about 1,430 kg/day of total CNG sales in FY25 (BGL annual report 2024-25).
  - Mother station: 2,000 kg/day (range 1,000–2,700). About 2,700 kg/day is roughly what one decant point can handle.
- **Allocation:** outlets are taken nearest first, out to 100 km by road.
- **Road distance:** straight-line distance × a detour factor. The factor is calibrated from the routed distance to the nearest outlet (clamped to 1.1–2.0), or is 1.35 when no route is available. IIT Bombay rural-road ratios are 1.30 for village to town and 1.40–1.52 for village to village.
- **Distance used in costing:** the volume-weighted mean one-way road distance, which gives the same total as costing each outlet separately. Output with no outlet inside 100 km is costed at the far end of the range and flagged.
- **Payload:** 3,000 water-litre Type-I cascade × 0.16 kg/L usable ≈ 480 kg per trip (range 400–720).
  - The 0.16 kg/L comes from methane density: 183–199 kg/m³ at 250 bar, minus about 13 kg/m³ left at the booster's ~20 bar residual (NIST, CoolProp).
  - MGL reports about 400 kg actual per trip and vendors quote 510 kg.
  - A 4,500 L cascade carries about 720 kg; a PESO-approved Type-IV 9,360 L cascade about 1,450 kg.
- **Trip cycle:** 2 × distance ÷ 30 km/h (range 25–36) + 2 hours, assuming a drop-and-swap cascade. Waiting for a 3.5–4 hour decant (BGL tender 629) is the high case.
- **Fleet:** trips × cycle hours ÷ 20 working hours, plus 10% spare.
- **Vehicle costs:**
  - Running cost: ₹15/km for fuel, tyres, maintenance and tolls (Tata 712 LPT running-cost sheet).
  - Fixed cost: ₹14 lakh per vehicle per year. This covers a ₹15 lakh LCV, two 3,000 L cascades at ₹12.3 lakh each (HPCL GeM award), two-shift crew and insurance.
  - Plus ₹300 per trip.
- **Compression:** compression to 250 bar is counted in plant electricity and capital, not again in delivery.

At 15 TPD near MLV-7, two sites 1.6 km and 10.3 km from the tap-off both need about 14 outlets at a weighted 43–45 km. Their cascade delivery cost is about ₹6/kg for both. CSE (2026) reports ₹2–9.5/kg for cascade transport.

**Pipeline routes.** Each site stores two pipeline options, one for the trunk and one for CGD:

| Route | Route length | Installed cost | Connection works | Lead time |
| --- | --- | --- | --- | --- |
| Trunk tap-off spur | Straight line × 1.15 (range 1.1–1.3) | ₹1.0 cr/km steel (0.6–2.0) | ₹1.75 cr (0.75–3.5): skid plus hot tap (about ₹12 lakh, GeM 2024) and high-pressure valve works | 18 months |
| CGD network spur | Straight line × 1.15 (range 1.1–1.3) | ₹1.0 cr/km steel (0.6–2.0) | ₹1.5 cr (0.6–3): metering, gas chromatograph, H₂S/moisture analysers, pressure reduction, odorant | 9 months |

- The ₹1 cr/km steel rate is the GOBARdhan DPI costing norm. The route-factor range and the skid costs are inferences.
- Operations cost 2% of the pipeline capital per year.
- Delivery pressures: CGD steel 26 bar (16–49); PIL trunk 70 bar (45–98 barg published entry range).

**What the model does not apply automatically:**
- **DPI grant:** 50%, capped at ₹50 lakh/km steel, within 75 km of effective length.
- **GAIL cluster model:** GAIL builds the gathering lines and shared injection works for clusters of two or more plants, preferably 20 TPD or more combined. The producer pays for its own compressor, gas chromatograph, SCADA and any length beyond 75 km.
- **Transport compensation:** SATAT ended on 1 Sep 2026. Under GOBARdhan the administered price is paid at the custody-transfer point, and cascade transport to a CGD entity is compensated separately at an unpublished rate. The synchronisation scheme pays ₹0/1.5/2.5 per kg for 0–50, 50–75 and >75 km.

Enter any confirmed grant or compensation as an override; the model does not assume eligibility.

When the compare table recalculates on a common route, it uses that route's own distance, unit costs, lead time and compression energy (cascade 250 bar, CGD 26 bar, trunk 70 bar). Values you entered yourself are kept.

# Model 7.0: screening-7.0 (29 November 2026)

**Electrical load.** The process load is built from components:

| Component | Basis |
| --- | --- |
| Feed preparation | Recipe-specific kWh per tonne of fresh feed: Napier 6, straw/EFB 15, dung 2, POME 1 |
| Digestion auxiliaries | 7 kWh/t (range 4–10) |
| Biogas upgrading | 0.22 kWh/Nm³ of raw biogas (range 0.16–0.30) |
| Compression | Isothermal work from 7 bar to the selected delivery pressure, divided by 65% machine efficiency. Counted once and not repeated in delivery cost |
| Water pumping | Pumping only; treatment and RO are excluded |
| Other auxiliaries | 8% of process load (range 5–12%) |

A manual kWh/kg value is an override. Average kW = kWh/day ÷ 24. Peak kW = average ÷ 0.70 load factor. kVA = peak ÷ 0.9 power factor. The transformer is the next standard size.

**Supply voltage.**
- Telangana (TGSPDCL GTCS cl. 3.2.2.1–3.2.2.3): up to 1,500 kVA at 11 kV. Up to 5,000 kVA at 33 kV, or 11 kV up to 2,500 kVA only on an exclusive feeder from a substation.
- Andhra Pradesh (APERC FY2025-26 tariff order cl. 6.1(1)): up to 1,500 kVA at 11 kV, with 33 kV allowed. Up to 2,500 kVA at 11 kV where technically feasible, otherwise 33 kV. Up to 5,000 kVA at 33 kV.
- A candidate on the wrong voltage, or across the state border, is listed with the reason it was excluded.
- Capital = line route × overhead or underground unit cost + bay, metering and transformer + development charges + security deposit:
  - TG development charge: ₹1,200/kVA plus 18% GST.
  - AP development charge: ₹1,800/kVA at 11 kV, ₹1,500/kVA at 33 kV.
  - Security deposit: ₹500/kVA per shift × 3. The three-shift count is an inference.

**Tariff.**
- Telangana HT-I(A), FY2026-27 order dated 30.03.2026, verified:

  | Voltage | Energy | Demand | Customer charge |
  | --- | --- | --- | --- |
  | 11 kV | ₹7.65/kVAh | ₹500/kVA/month | ₹2,000/month |
  | 33 kV | ₹7.15/kVAh | ₹500/kVA/month | ₹3,500/month |

  - ₹/kWh = (energy + ToD average) ÷ power factor + customer charge per kWh.
  - ToD average for a flat 24-hour load = (+1.5 × 8 h − 0.5 × 8 h) ÷ 24.
  - The high case adds ₹0.30/kWh for fuel and power purchase cost adjustments.
- Andhra Pradesh HT-III(A): only the ₹475/kVA/month demand charge is verified. Energy uses a labelled planning rate of ₹7/kWh until the order text is confirmed.

**Score, evidence and constraints.** These are reported separately:
- **Attractiveness** is the weighted site score (weights unchanged).
- **Evidence confidence** is a 0–100 index of how much of each weighted part rests on observed or confirmed inputs.
- **Constraints** are listed, for example a negative base margin or an unresolved buyer quantity.
- The **unresolved range** varies only unresolved parts between 0 and 1, with known parts held at their values. If that range crosses a decision tier, the summary says so.

**Sensitivity.** One input is varied at a time with the others held at the base case: price, procurement cost, EPC capital, electricity intensity, utilisation, interest, staffing and route distance. The table reports the margin range, the swing, and whether the margin changes sign. These are planning ranges, not probability intervals.

**Audit fixes.**
- "Other auxiliaries" load was double counted.
- The unresolved range included the spread of known factors.
- Partial groundwater data produced NaN in the water assessment.
- Forced reloads shared one cache key, and one caller's abort cancelled the request for everyone.
- Switching tabs lost the scroll position.

Saved snapshot v4 stores the model version, economics, evidence index, constraints, sensitivity and load/power/water summaries. Older v3 saves still load.

# Model 6.0 — decision workspace (29 November 2026)

The five workspace views are Summary, Supply, Utilities, Costs and Evidence. Expanding the panel changes its width; switching views retains the underlying detail, sources, optional overrides and quotes. Score tiles open the relevant calculation.

Overall weights remain offtake 35%, feedstock 35%, plant water 20%, power 10%. The automatic offtake component now combines network proximity (40%), delivery affordability (30%) and accepted buyer quantity coverage (30%). Missing buyer quantity uses an explicitly unconfirmed neutral 50 scenario with wider planning bounds. Confirmed zero acceptance scores zero. GA residual remains informational and has zero decision weight. Water and feedstock without local observations are shown as unresolved rather than measured results. Existing Napier procurement, irrigation, seasonality and delivered-cost checks remain active.

The progress bar counts nine settled source checks plus the deterministic calculation. A failed or partial check can finish; 100% means the analysis has settled, not that all data is available or verified. Paid research is separate. The summary shows base and downside margins alongside source confidence and unresolved confirmations. Model bands are planning sensitivities, not probability intervals.

Data.gov integration needs the exact personal DATA_GOV_API_KEY in server-side Vercel Preview settings, followed by redeployment. Do not prefix it VITE_, commit it, or save it in browser storage. The screenshot mineral-permit resource is unrelated to industry discovery. Udyam uses resource 8b68ae56-84cf-4728-a0a6-1be11028dea7 and filters State/District. The user-screenshot credential test returned HTTP 403; live Udyam access remains unverified until a valid credential is configured. Limited pages advance by the actual records received and are never reported as complete when the declared total is larger. Separate authorised departmental APIs require their own access agreements.

# Capacity comparison and financial model 5.0 — 29 November 2026

This release adds a local counterfactual workbench for 10/12/15/20 TPD (plus the current size) across cascade, CGD and trunk delivery. It reuses one loaded source snapshot and makes no extra provider/research calls. Changing capacity regenerates size-specific budget assumptions instead of transferring an EPC or connection quote to another design; changing route clears route-specific quotes and buyer acceptance. CGD city-gate and trunk tap-off leads use their own distances. Neither represents a surveyed injection connection.

Seasonal purchases are capped to required and available supply. Unused potential acreage is not bought as inventory. Per-feedstock cyclic opening stock is computed for the supported annual quantity; permanent supply deficits are reported separately and cannot be covered by fictitious opening stock. A manually entered Napier supply ceiling, including zero, limits satellite-derived potential. Monthly rain/irrigation stress weights Napier purchases; a confirmed harvest-month override takes precedence. Working-stock financing uses the greater of a 30-day planning minimum and seasonal opening stock divided by daily intake; the editable range is 0–365 days. These are monthly planning approximations, not a storage-degradation or harvest scheduling optimiser.

Confirmed zero plant water remains zero and fails the supply constraint. Invalid feedstock shares suppress cost/profit/DSCR claims until the recipe totals 100%. Missing confirmations remain explicit; GA residual never influences score or verdict.

Economics now scales variable water, procurement and procurement financing with actual output while retaining fixed infrastructure, staff, demand charges and own-farming commitments. Cash operating expenses exclude annualised capital recovery before debt service. Indicative debt includes plant/land, owned power and water assets and the selected pipeline assets; gross funding also includes working capital. Interim delivery weights first-year pipeline capital recovery by operating share, while financing includes the full selected owned asset. Break-even solves fixed-design annualised profit over 1–100% utilisation with full fixed/variable expenses and discrete cascade trips. An unprofitable plant at full output has no reported break-even. Tax, detailed debt drawdown, subsidy release and ramp-up remain outside this screening calculation.

Saved-site comparisons show frozen score and economics from the same explicit save, model version, timestamp, source-group coverage, downside and constraints. A snapshot older than 24 hours, from an earlier model, or without a valid date requires reassessment. This freshness rule concerns assessment time, not the vintage of each dataset. Different capacity/recipe/delivery/price assumptions are not highlighted as a shared winner. Saves remain browser-only; GeoJSON import validates points/duplicates and failed storage writes report failure. CSV exports quote multiline data and defuse spreadsheet formulas in imported text. The raster library and comparison calculation load on demand.

# Procurement and sales model 4.0 — 29 November 2026

This update supersedes the 3.0 land/feedstock rules below. Figures are calculated automatically; a missing quote is an evidence qualification, not an unfilled engineering requirement.

## Land-source repair and vintage

The primary path is the same-origin `/api/landcover` endpoint. It queries the latest available Esri/Impact Observatory Sentinel-2 annual imagery year, then explicitly filters every histogram to that year. The previous API labelled the latest year without constraining the mosaic, and the UI depended on a separate browser SAS/raster path. The current service was checked on 29 November 2026: imagery year 2025, all 10/15/20/25/50 km rings returned around Dendukuru. Recheck provider status on refresh; do not claim imagery is real-time.

Class-bin centres are decoded from actual histogram bounds. Areas use Mercator pixel ground scale and are checked against circle area and classified coverage. Rangeland is mapped once as grass/range, not separately added as shrub. Water, woodland, built area and wetlands are excluded from candidate agricultural classes. This does not establish private ownership, permitted land use, an irrigation right or willingness to lease. Protected/public grazing land may remain inside a coarse class and requires cadastral/site checks.

When the annual service fails, the independent fallback reads unsigned public ESA WorldCover 2021 S3 COGs, with one range request at a time. No browser SAS token/STAC request is required. Each provider keeps its actual vintage. Last-good statistics are retained where available. Source diagnostics are exposed separately; unobserved land uses conservative priors, never a 100% feedstock score.

## Spatial procurement model

Each annulus is divided into four **representative catchment zones**. These are statistical sampling areas, not cadastral polygons, land offers or individual farmers. Class areas are apportioned across sectors because aggregate histograms do not locate each crop field; the app states this limitation. Each zone samples government groundwater observations at its own location. The plant mandal extraction category is not copied to the entire agricultural radius. Up to eight nearby wells and their dates/distances remain in the groundwater model; lack of nearby observations lowers suitability.

Water suitability uses summer groundwater depth, proximity/quality of observations, peak irrigation deficit, soil-pH suitability and a small mapped-canal lead. Canal proximity contributes at most five percentage points and never proves command area or allocation. The model estimates peak and annual irrigation, pumping head and cost. Gross convertible land is reduced for competing crops and plausible irrigation reliability. Default competition/switching factors: low 1, medium 0.75, high 0.5, unknown 0.65. These are explicit screening judgements, not observed farmer willingness.

Potential irrigable acres = class-based switching area × competition factor × (0.25 + 0.65 × water suitability). Yield = regional irrigated yield scenario × (0.65 + 0.35 × zone water suitability), unless a user yield override is supplied. Supply is reduced by reserve/competition before procurement allocation. Loss increases required purchases as before. Available land is not assumed to be free of other buyers or under contract.

Costs are computed for each zone, and demand is allocated to lower delivered-cost potential supply first. A deficit is reported explicitly with an outside-radius price allowance at 1.3 × max(₹1,800/t, highest in-radius cost). This is a budgeting stress allowance, not an asserted outside supplier or available quantity. The interface shows supported capacity and a 65% yield/supply downside scenario, which is a sensitivity assumption. The suggested radius is the smallest meeting modelled demand within 5% of the lowest modelled delivered cost.

## Growing, procurement and sales costs

Prefilled **planning allowances**, not local achieved prices, unless replaced by a quote or validated source:

| Input | Base assumption |
| --- | --- |
| Annual agricultural lease | ₹25,000/acre |
| Annualised establishment | ₹7,500/acre |
| Manure/fertiliser | ₹18,000/acre/year |
| Cultivation labour | ₹12,000/acre/year |
| Repairs/other cultivation | ₹6,000/acre/year |
| Harvest/chopping | ₹300/t |
| Loading/handling | ₹100/t |
| Storage | ₹100/t/month, one month |
| Farmer margin | 15% on growing and harvest cost |
| Biomass truck | ₹50/vehicle-km, 10 t usable payload |
| Buyer/farmer payment | 45 / 7 days |
| Seasonal working stock | 30 days |
| Sales quality/settlement allowance | 3% of gross realisation |
| Credit-loss allowance | 1% of net realisation |

Irrigation pumping cost per m³ = max(₹0.5, 0.002725 × (summer depth + 20 m) / 0.55 pump efficiency × electricity rate) + ₹0.35 maintenance allowance. It is not a measured bore energy bill or a claim that agricultural power is available/subsidised. Irrigation volume derives from monthly reference ET minus 70% effective rain and application efficiency. Annual rainfall alone cannot eliminate dry-month demand.

Farm-gate economic price = ((lease + establishment + fertiliser + labour + other + irrigation)/yield + harvest) × (1 + farmer margin) + loading + storage. Two-way haul = 2 × route km × vehicle-km cost / usable payload. Quoted farm-gate prices override growing-cost reconstruction and are not added a second time. A source-specific manual transport quote takes precedence over the generic vehicle rate. The selected annual Napier budget, including any explicit shortage allowance, feeds the full economics calculation; farmland lease is not also charged as plant-land capital.

A single cached OSRM table request computes representative farm-access and nearest-CNG driving distances. These are road routes for the routing profile, not a heavy-vehicle access or bridge-load survey. Road-matching is checked separately per destination: an off-road point does not invalidate the whole matrix. Matched routes include the road-snap distance as unverified last-mile access; points over 1.5 km from a mapped road use the labelled 1.35 × straight-line allowance. Public OSRM is best-effort; production service capacity may require an approved host or self-hosting.

Net gas realisation deducts the sales allowance. Working-capital interest includes the buyer/farmer cash gap plus seasonal inventory days at the scenario interest rate. Credit allowance and financing are separate cost rows. Negative base margin changes the decision to a procurement/sales imbalance; a negative downside margin flags sensitivity. A numerical proximity score cannot override those economic warnings. Scheme price, subsidies, buyer acceptance and volume commitments remain unconfirmed unless recorded; GA residual contributes zero points.

## Feedstock scoring scrutiny

Napier subfactors: land/supply coverage 25%, spatial irrigation 25%, delivered-cost affordability 20%, logistics 15%, seasonality 10%, evidence 5%. Coverage uses a diminishing-return curve, not an immediate perfect score once 1.5× acres exists. Affordability compares delivered fresh-feed cost with a 22%–50% gross-gas-revenue feedstock budget range, converted using the input feed-to-gas ratio/loss. These budget shares are model judgements, not industry guarantees. Water and supply bottlenecks multiply the composite result. Evidence ceiling: unobserved land 50%, observed satellite cover without verified farmer agreements 80%, verified scenario with parcel records at most 95%.

The overall feedstock component weights Napier and other feedstocks by gas contribution. Each non-Napier feedstock keeps its own supply coverage. A surplus of Napier does not cancel a dung/POME/residue shortfall. Overall offtake/feedstock weights remain equal at 35% each, plant water 20%, power 10%. Estimated land or cost uncertainty remains visible in confidence and planning bands.

## Source registry and ownership records

`/data/source_catalog.json` lists 17 government, research and private sources with access mode and actual integration status. Live statistics do not imply a live owner-record API. Bhu Bharati's land-detail search requires administrative/survey selection and CAPTCHA; newer farmer services describe Aadhaar authentication. AP MeeBhoomi/BhuNaksha require the relevant record identifiers. Bhuvan has layer-specific access/reuse terms. API Setu requires organisation/publisher access. Surepass advertises a commercial Telangana land-record API but needs a vendor agreement/credentials and coverage/schema confirmation; it is catalogued, not falsely described as connected.

Authorised GeoJSON parcel exports can attach survey/subdivision, owner name, recorded extent/type, source URL and record date. Polygon area can be estimated when a recorded acreage is absent and is labelled as geometry-derived. Aadhaar, passport/passbook numbers and farmer phone numbers are not imported. Ownership names remain in the user's local scenario, are not sent to AI and are not added to a public database. No owners or survey boundaries are inferred from satellite crop cover. Automatic legal-owner retrieval remains blocked on appropriate publisher/vendor access and cannot be promised from coordinates alone.

## Concurrency and validation

At most two live site jobs run in a browser session. Pending jobs are cancelled for closed selections; research joins the same queue. Server upstream fetches use a shared two-slot limiter per serverless instance, not a claim of a globally distributed limit. Groundwater direct HTTPS requests use that limiter too, with a total request budget; primary telemetry is scheduled before WRIS district fallbacks. OSM batches requested context into one query raced across two mirrors. Land histograms are requested sequentially, cached and deduplicated; fallback raster range reads are serial. Routes use a single cached matrix. Browser/source caches and late-result guards remain active.

Tests cover inflation resistance, higher leases, aquifer depth across the catchment, route costs, missing mixed-feedstock supply, outside-radius deficits, cash-cycle effects, parcel provenance/privacy, histogram units/vintage, source fallback metadata and strict request concurrency. Local spatial cross-validation still does not measure bore-drilling success or future-season supply reliability.

---

# Automatic screening model 3.0 — 29 November 2026

This is a site-shortlisting model, not a surveyed DPR or a drilling-success forecast. The interface starts with a complete, low-confidence planning scenario and replaces assumptions as usable live data arrives. API failure does not turn assumed values into observations. Historic datasets remain historic after refresh.

## Groundwater model and plant water

The local nonparametric model is distance/recency-weighted nearest-neighbour median regression over up to eight monitoring wells within 50 km. Reject QC-flagged readings, negative/non-numeric depths and readings older than 240 days. Weight = 1 / ((1 + km)^1.5 × (1 + age_days / 90)). Use the weighted median of depth below ground. Source coordinates, date, distance and agency remain in the assessment.

With at least five geolocated wells, report leave-one-well-out mean absolute error for up to 40 wells. Predict each held-out well from up to eight other wells. This is a local spatial diagnostic, not independent future-season validation; spatial correlation and aquifer boundaries can cause substantial errors. No claimed drilling-success accuracy, trained power-cost ML or calibrated 95% interval exists.

The planning half-width is max(4 m, 0.6 × weighted p90–p10 spread, held-out MAE) + nearest-distance × 0.35 m/km + weighted-age / 60 m. Floor the lower depth at zero. No observations: explicit 20 m water-level prior and broad range. Category suitability: safe 0.8, semi-critical 0.6, critical 0.4, over-exploited 0.2, saline 0.15, unknown 0.45. These are scoring judgements, not CGWB probabilities. Water score = 65% category suitability + 35% × max(0, 1 − regional summer depth / 60 m). Category assessments may be district fallbacks and are labelled by the source API.

Water-level depth is distinct from bore construction depth. A known bore/tubewell construction depth over 40 m can provide a budget analogue. Dug-well depths are excluded. Otherwise use a deliberately broad **120 m drilling budget prior, 60–240 m** (lower limit can rise when water is deeper). This is a generic planning assumption, not a district geological conclusion. Source: project planning assumptions. Productive fracture depth, aquifer yield and water quality require field investigation.

Makeup water = 10 m³/day per TPD CBG (planning range 6–15). Untested bore discharge = 100 L/min (25–250), pumping 12 hours/day (8–16), seasonal factor 0.7 (0.4–0.85). One-bore scenario = discharge × 60 × pumping hours × seasonal factor / 1000. Working bore count = ceil(plant demand / one-bore scenario). Multiple bores are not independent supplies; interference is unknown. Standby is a recommendation to consider, excluded from calculated working-bore budget. Storage = two days of demand (one–three). Water works budget per working bore = depth × ₹1,200/m + ₹2 lakh pump allowance, plus ₹1,800/m³ storage. Pumping/treatment price prior ₹8/m³ (3–25). These are unquoted project allowances. **Demand-sized bore count never awards a perfect water score.** Only explicit tested-supply evidence uses a user-confirmed supply/demand score.

Farm parcels trigger separate groundwater requests at their coordinates. Pending/failed requests use available regional well coordinates with distances recomputed for the farm, or the broad prior. Farm estimates are not measurements. Generic 65% irrigable-area and 100 L/min discharge scenarios are prefilled until overridden; neither is treated as verified entitlement.

## Napier irrigation and land

Use ten completed years of Open-Meteo precipitation and FAO reference ET₀, aggregated by month. Gross irrigation per month = max(0, ET₀ − 0.7 × rainfall) / application efficiency; default efficiency 0.8. Multiply mm by 4.046856 and acres for m³. Monthly deficits remain even if annual rain exceeds annual ET₀. This is a reference-ET water-balance approximation, not a calibrated Napier crop model; crop coefficient, soil storage and irrigation scheduling need local calibration. Separate plant makeup water from farm irrigation.

Weather failure: explicit generic 900 mm/year rain and 1,600 mm/year ET₀ scenario, seasonally distributed in the model. Napier yield prior = 100 t/acre/year × (0.7 + 0.3 × water suitability), planning band 45–125. This is a scenario response, not a field-yield ML prediction. Gas conversion 22 t fresh Napier / t CBG, 330 days and 12% loss remain editable project benchmarks. Required acres = annual fresh feed / (yield × (1 − loss)).

Land comes from ESA WorldCover **2021**, 10 m source imagery sampled at an overview. Its class areas are km², converted using 247.10538 acres/km². Default potential switching fractions: crop 5%, grass 30%, shrub 20%, bare 10%. Do not infer ownership, irrigation or farmer consent. Failure/pending lookup: 0.5% of catchment area as a labelled planning availability scenario; band 0.2–3 times that estimate. Observed-class potential band 0.5–1.3 times estimate. Potential annual Napier = acres × estimated yield, reduced by the existing supply reserve. Non-Napier free supply defaults to zero until quantified; mill capacity is not invented surplus.

## Power access and budget

Source: OSM tagged lines, cables and substations. Preserve multiple voltages (e.g. 132/33 kV); only explicit 11 or 33 kV terminals establish a mapped screening candidate. Unknown voltage remains unknown. Known cross-border assets are excluded from automatic candidate selection. An industry alone never supplies a connection distance or score bonus.

Whole-plant electricity = 0.9 kWh/kg CBG (0.65–1.2). Estimated kVA = daily kWh / 24 / 0.7 load factor / 0.9 power factor. Route = candidate straight-line distance × 1.35. No candidate: explicit 5 km route scenario, 0.5–15 km range, not an asserted local line. Tariff ₹7/kWh (5.5–10), demand charge ₹450/kVA/month (250–700): **project planning rates**, not approved state tariffs.

Overhead-line allowance: ₹10 lakh/km at 11 kV (6–20); ₹18 lakh/km at 33 kV (12–35). Fixed transformer/protection/bay/deposit allowance = ₹25 lakh + ₹2,500/kVA. These are project budget assumptions, not an extracted DISCOM installed-work quotation. APCPDCL FY2025–26 cost data provides a dated material/scope reference; it does not prove the model's composite per-km rates. Applying this reference in Telangana is a transferred benchmark with low confidence. Reinforcement, crossings, underground cable, rights of way and utility works may greatly increase cost.

Model 6.0 power score: route accessibility 40% × 1/(1 + route km/5), capital affordability 35% × clamp(1 − connection capital/(0.15 × EPC capital)), and connection evidence 25% (0.65 for a mapped substation, 0.75 for a mapped line, 1 for confirmed connection evidence). Unconfirmed mapped candidates are capped at 80/100; confirmed scenarios at 95/100. If there is no eligible candidate or confirmation, power remains unresolved: a neutral 50 midpoint and broad 5–95 planning band are carried into the aggregate. This is an explicit uncertainty treatment, not observed supply feasibility or a calibrated probability. Known jurisdiction mismatches, unknown voltage and high-voltage-only assets do not become eligible 11/33 kV leads. When both 11 and 33 kV are explicit, the model selects 11 kV; final suitability still needs DISCOM sanction. Actual feeder headroom, route and reinforcement remain unconfirmed.

## Delivery, economics and evidence

Cascade road km = nearest operational CNG/mother distance × 1.35 (25 km straight-line fallback). Payload 500 kg (350–750), vehicle running cost ₹40/km (25–65), ₹300/trip handling (100–800), cycle round trip at 35 km/h + 2 hours handling. Fleet allowance ₹12 lakh per required working vehicle per year, separate from running cost. Additional delivery compression 0.1 kWh/kg (0.05–0.2), requiring EPC cost-boundary review. All are generic unquoted assumptions. No buyer acceptance is inferred.

Pipeline route = listed tap-off distance × 1.4 (25 km straight-line fallback); ₹60 lakh/km (30–120), injection skid/tie-in ₹150 lakh (75–300), 2% annual capital maintenance and 12-month lead time (6–24). No operator allocation, accepted pressure, route or commissioning promise is inferred.

Other generic project budget priors: EPC/civil ₹3 crore/TPD (2–4), land/access ₹2 crore (0–6), working capital ₹0.15 crore/TPD (0.08–0.30); annual labour ₹4 lakh/TPD (2.5–6), maintenance 2% of EPC capital (1–4%), other operating allowance ₹2 lakh/TPD (1–4). Feedstock purchase prices use the bundled library; haul ₹4/t-km (2–7), average catchment distance 0.65 × radius (0.3–1). These are **not source-backed vendor quotations**. Do not treat any displayed profit as guaranteed. The planning cost range varies cost assumptions together while holding output/mix fixed; it is sensitivity, not probability. Subsidies and buyer acceptance stay unconfirmed and are not manufactured to make economics attractive.

Offtake and feedstock remain equally weighted at 35% each; plant water 20%, power 10%. GA residual capacity contributes **zero** to score, verdict and readiness. Each component displays weighted points and its basis. Overall score bands are planning sensitivities, not calibrated likelihoods. Missing confirmations keep evidence confidence low. Exports retain model version, per-input provenance, ranges, observation dates, score history, assumptions and evidence.

## Optional AI enrichment

After one successful passcode unlock, an expiring signed HttpOnly/Secure/SameSite cookie enables explicitly requested research for eight hours; paid research starts only when Run is selected. Browser raw passcodes are not persisted. The server retains same-origin checks, per-instance hourly rate limits, concurrency limits, duplicate-job protection and bounded cache. OpenAI remains the default configured lower-cost provider; it is not silently replaced by another provider when credit is unavailable. Billing failure pauses requests for ten minutes, while deterministic estimates keep working.

Only an allowlisted engineering field with exact unit, finite bounded value/range, recent data date (at most three years), local applicability, a primary-source URL actually returned by web search, and a substantive basis can update assumptions. A URL is provenance, not independent verification of the AI's interpretation. Current district/mandal/site names must match scope; DISCOM entries must name the applicable district. Missing place resolution defers AI application. Source content cannot change formula/code, approvals, measured flags, buyer acceptance, output capacity or evidence confirmations. Actual/manual values take precedence. Research cache is seven days. Broader market commentary remains display-only.

## Primary source references

- CGWB monitoring: https://cgwb.gov.in/en/ground-water-level-monitoring
- India-WRIS measurements: https://indiawris.gov.in/wris/#/groundWater
- Open-Meteo history: https://open-meteo.com/en/docs/historical-weather-api
- ESA WorldCover: https://esa-worldcover.org/en
- OSM: https://www.openstreetmap.org/copyright
- APCPDCL 2025–26 material cost data: https://www.apcpdcl.in/cost-data/Cost-data-2025-26.pdf
- APCPDCL connection fee categories and separate service-line works: https://www.apcpdcl.in/faqs.php

These references support dataset meaning and cost scope. Generic numerical priors above are explicitly project planning assumptions until a relevant source or quote replaces them. They must be calibrated against completed plant utility bills, pumping tests, farm yields and actual DISCOM quotations before a credible supervised model for these outcomes can be claimed.

## 7.3i: project cost build-up

Napier EPC is Rs 5 cr/TPD (user decision 30 Nov 2026). On top: land (0.6 acres/TPD x Rs 30 lakh/acre x 1.15), pre-operative and contingency (6% of EPC), loan processing (1% of debt), interest during construction (half a year on the debt share), plus the separately modelled power connection, water and pipeline. All of these are planning priors; replace with a land valuation, sanction letter and EPC schedule.

## Napier operating book

Delivered Napier = farm-gate + haul per km. Farm-gate comes from the Rs 1,100/t delivered mill price within 15 to 20 km less haul (no lease line). Own-lease cost per tonne = (lease + inputs + irrigation) / yield + harvest + loading + storage + haul, no farmer margin. Walk-away km = (50% of gas price per tonne of Napier - base cost) / haul per km.
