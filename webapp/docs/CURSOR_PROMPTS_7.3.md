# Cursor prompts — CBG Atlas screening-7.3

Run **one prompt at a time**, in order. After each: `cd webapp && npm test && npm run build`, check the app at pin 16.887, 80.243 (near PIL MLV-7), then commit.

Defaults chosen (change in config later if needed):
- GA residual stays out of the score; shown only as an information flag.
- Compression/transport payments included in the base case, excluded in the downside case, marked "unverified under ACP".
- Plant capex prior = feed-weighted library value (Napier 6.5 Cr/TPD); user override still wins.

---

## PROMPT 0 — Context (paste first, every new Cursor chat)

```
You are working on CBG Atlas, a Vite + MapLibre + Vercel app in webapp/.
Before writing code, read:
- AGENTS.md
- webapp/docs/IMPLEMENTATION_STATUS.md
- webapp/public/docs/ESTIMATION_MODEL.md
- webapp/docs/SCORING_REVIEW_7.3.md   (the plan you are implementing)
- webapp/src/sitescore.js, engine.js, estimation.js, procurement.js, delivery-model.js, assessment.js, analysis.js
- webapp/public/data/feedstock_library.json

Hard rules:
1. Do not change part weights in SITE_WEIGHTS (30/25/25/12/8) or LEGACY_WEIGHTS. Do not add a new weighted part.
2. New items enter only as: (a) ₹/kg inputs to economics, (b) factors inside an existing part, (c) gates/constraints, (d) information flags.
3. GA residual capacity must never change score, gates, or verdict. It may appear only as an information flag.
4. Every new constant lives in feedstock_library.json as { value, unit, source, confidence, status } where status ∈ verified | verify | estimated. No magic numbers in code.
5. Unknown inputs stay unresolved (0.5 midpoint, 0–1 band) — never zero, never optimistic.
6. Keep live concurrency at two jobs/upstream operations per instance. Do not add manual-input requirements; every new input gets a planning prior with a low/high range via put() in estimation.js.
7. Bump SCORE_MODEL_VERSION once per prompt (7.3a, 7.3b, 7.3c). Saved sites from older versions must show "Older model — reassess" through the existing mechanism, not be silently rescored.
8. Add tests for every formula. All existing tests must still pass. Run npm test && npm run build before finishing.
9. Update public/docs/ESTIMATION_MODEL.md (new top section) and docs/IMPLEMENTATION_STATUS.md (new top section) with formulas, values, sources and limits.
10. Show me a plan (files + functions) before editing, then implement.
```

---

## PROMPT 1 — Phase A: correctness fixes (screening-7.3a)

```
Implement Phase A from docs/SCORING_REVIEW_7.3.md.

A1. Price scheme (fixes ₹110.5/kg overstatement)
- Add to feedstock_library.json globals:
  price_schemes: {
    acp_gobardhan: { inrPerMmbtu: 2110, mmbtuPerKg: 0.04645, refInrPerKg: 98,   status: "verified", source: "GOBARdhan guidelines 2026: ₹2,110/MMBtu ≈ ₹98/kg at 95% CH4, excl. taxes and compression" },
    sync_gail:     { inrPerMmbtu: 1478, mmbtuPerKg: 0.05237, refInrPerKg: 77.4, status: "verified", validTo: "2027-04-30", source: "GAIL CBG–CGD synchronisation table" }
  }, default_price_scheme: "acp_gobardhan"
- engine.js DEFAULTS: add priceScheme: 'acp_gobardhan'; derive priceMmbtu and energyMmbtuKg from the scheme unless the user explicitly overrode them (respect manualOverrides).
  priceKg = scheme.inrPerMmbtu × scheme.mmbtuPerKg
- Migration in normaliseInputs: if raw.priceMmbtu === 2110 && raw.energyMmbtuKg === 0.05237 and no manual override flag → treat as old default, apply scheme, set I.priceBasisCorrected = true (show a small note in Costs).
- Scenario UI: a select for price scheme (ACP / GAIL synchronisation) next to the existing energy-basis input.
- Sensitivity: add "ACP not active (sync price)" as a scenario row.

A2. Delivery payments by route
- feedstock_library.json globals:
  compression_pay_inr_per_kg: { cascade: 8, dcu: 8, cgd: 2, trunk: 2, status: "verify", source: "GAIL table; applicability under ACP unconfirmed" }
  transport_pay_bands: [ {maxKm:50, inrPerKg:0}, {maxKm:75, inrPerKg:1.5}, {maxKm:null, inrPerKg:2.5} ], applies_to: ["cascade"], status: "verify"
  include_delivery_pay_in_base: true
- delivery-model.js: export deliveryCredit(route, oneWayRoadKm, cfg) =
    compressionPay[route] + (route==='cascade' ? transportPay(oneWayRoadKm) : 0)
  For cascade use the volume-weighted outlet distance already computed in the outlet plan.
- engine.js: when I.deliveryCreditKg is not user-overridden, set it per route from deliveryCredit(). Apply in routeEconomics for each of cascade/CGD/trunk separately.
- Downside margin: exclude delivery credit (conservative).
- Show "+₹X/kg compression/transport payment (unverified under ACP)" in the route comparison table.

A3. Plant capex prior by feed mix
- estimation.js line ~192: replace tpd*3 with
    crPerTpd = Σ_i gasShare_i × capex_inr_cr_per_tpd[feed_i or default]
    plantCapexCr = tpd × crPerTpd ; low = ×0.8 ; high = ×1.25
  using globals.capex_inr_cr_per_tpd (napier 6.5, paddy_straw 6.5, default 5.0).
- maintenanceLakhYr keeps 2% of plantCapexCr (it will rise automatically).

A4. Capital assistance and state incentive
- feedstock_library.json globals (status "verify" unless stated):
  central_capital_assistance: { mainCrPerTpd: 1.25, machineryShare: 0.5, machineryCapCrPerTpd: 0.75, projectCapCr: 30,
     tranches: [0.25, 0.25, 0.5], finalTranchePlf: { full: 0.75, zero: 0.50 }, liquidFeedExcluded: true, liquidFeedMaxShare: 0.5 }
  state_incentive: { AP: { fciShare: 0.20, capCrPerTpd: 1.0, years: 5, minTpd: 10 }, TG: { fciShare: 0.20, capCrPerTpd: 1.0, years: 5 } }
  Mark liquid feeds in the feedstock list with "liquid": true (pome).
- New pure function in engine.js: capitalAid(I, plantCapexCr, plf) returns
    eligibleTpd = liquidGasShare > liquidFeedMaxShare ? 0 : tpd
    mainAid      = mainCrPerTpd × eligibleTpd
    machineryAid = min(machineryShare × I.machineryCapexCr, machineryCapCrPerTpd × eligibleTpd)   // machineryCapexCr new input, prior 0.10 × plantCapexCr
    central      = min(mainAid + machineryAid, projectCapCr)
    finalFactor  = plf ≥ 0.75 ? 1 : plf ≤ 0.50 ? 0 : (plf − 0.50) / 0.25
    centralReceived = central × (0.25 + 0.25 + 0.50 × finalFactor)
    stateAnnual  = min(fciShare × (plantCapexCr + landCapexCr), capCrPerTpd × tpd) / years   (0 if tpd < minTpd)
  plf = I.utilisationPct / 100.
- Use central aid in financing outputs only: funding, peak equity, DSCR, subsidyBridgeCr (replace the current grantsCr-only logic; grantsCr user value still overrides).
- Score: the "Plant and connection capital" factor stays on GROSS capex (site-neutral).
  Add the state incentive as a ₹/kg credit in base margin: stateCreditKg = stateAnnual × 1e7 / annualKg, discounted over its 5 years to an equivalent annual value with the existing crf().
- Cash flow: central aid tranches at month COD−6, COD, COD+12 (configurable via subsidyDelayMonths); state incentive yearly for years 1–5.

Tests (new file test/model73a.test.js):
- ACP scheme 15 TPD → gross priceKg ≈ 98.0 (±0.1); sync → ≈ 77.4.
- Old default migration flips 110.5 → 98 and sets priceBasisCorrected.
- deliveryCredit: cascade 40 km = 8; cascade 60 km = 9.5; cascade 90 km = 10.5; trunk = 2; cgd = 2.
- Downside margin excludes delivery credit.
- Capex prior 15 TPD 100% Napier = 97.5 Cr; mixed 75% napier / 25% default gas share = 15 × (0.75×6.5 + 0.25×5) = 91.875.
- capitalAid 15 TPD, machinery 9.75 Cr: main 18.75 + machinery min(4.875, 11.25)=4.875 → 23.625; PLF 0.6 → received = 23.625 × (0.5 + 0.5×0.4) = 16.54.
- 20 TPD capped at 30. POME 60% gas share → 0.
- State AP 15 TPD, FCI 100 Cr → min(20, 15)/5 = 3 Cr/yr; 8 TPD AP → 0.
- GA residual still has zero effect on score (keep/extend existing GA-independence test).
- Snapshot: same pin scored before/after shows lower margin; tier may change; saved 7.2 site shows reassess.

Docs: add "Model 7.3a" section to ESTIMATION_MODEL.md with each formula and the effect table from SCORING_REVIEW_7.3.md §5.
```

---

## PROMPT 2 — Phase B1: feedstock competition from registered plants (7.3b)

```
Implement B1 from docs/SCORING_REVIEW_7.3.md.

Data: GOBARdhan plants already loaded (public/data/plants.geojson with tpd, status, feedstock text). Exclude I.ownPlantId.

New pure module src/competition.js:
  statusWeight = { operational: 1.0, commissioned: 1.0, under_construction: 0.7, planned: 0.3, registered: 0.3, unknown: 0.3 }
  feedMatch(plantFeedText, feedId): keyword map per feed
     napier: /napier|grass|energy crop/i ; paddy_straw: /paddy|straw|agri.?residue/i ; cow_dung: /dung|cattle|gobar/i ;
     press_mud: /press ?mud|sugar/i ; pome|efb: /palm|pome|efb/i
     match → 1, text present but no match → 0, text missing → 0.5
  lensOverlap(R1, R2, d): standard circle–circle intersection area / (π R1²), clamp 0–1
  competingT(feedId, pin, R_supply, plants, cfg):
     Σ_p p.tpd × t_per_tpd(feedId) × days × statusWeight(p.status) × feedMatch(p.feed, feedId) × lensOverlap(R_supply, cfg.competitorRadiusKm, d(pin,p))
  autoPct(feedId) = min(cfg.maxCompetitionPct, 100 × competingT / grossSupplyT(feedId))

Config (feedstock_library.json globals): competitor_radius_km 25, max_competition_pct 60, status weights above. status "estimated".

Wire-in:
- estimation.js: put('competingSupplyPct', max(userValue, autoPct for each feed), low = autoPct×0.5, high = min(60, autoPct×1.5), '%', 'Registered CBG plants overlapping the supply radius, weighted by status and feed match').
  Per-feed: apply each feed's own autoPct (procurement.js line ~39 and engine.js ~131 currently use one global competingSupplyPct — add I.competingByFeed[feedId] and fall back to the global).
- Napier dairy competition: add input dairyDensityPerKm2 (prior: unknown → switchFactor unchanged). If provided: switchFactor × clamp(1 − dairyDensity/400, 0.6, 1). Status "estimated", source Livestock Census 2019 district.
- UI Feedstock tab: table "Competing plants" (name, distance, TPD, status, feed match, overlap %, tonnes/yr), and the resulting % per feed.
- Offtake "GAIL cluster potential" factor unchanged — nearby plants stay positive there; note the double role in the basis text.

Tests (test/competition.test.js): lens overlap at d=0 → 1, d ≥ R1+R2 → 0; operational Napier plant 15 TPD at 10 km reduces Napier supply; dung plant does not reduce Napier; planned plant weighs 0.3; own plant excluded; cap at 60%.
Bump to screening-7.3b.
```

---

## PROMPT 3 — Phase B2: offtake firmness + GA information flag (7.3b)

```
Implement B2 from docs/SCORING_REVIEW_7.3.md.

- New input offtakeArrangement: 'firm' | 'reasonable_endeavours' | 'none' (default 'none'), shown next to accepted TPD in the Supply tab.
- In offtakeFactors() "Accepted buyer quantity":
    none → unchanged (unresolved 0.5 unless quantity entered)
    reasonable_endeavours → value = 0.4 × acceptedShare, known = true
    firm → value = acceptedShare, known = true; E.offtake confirmation still required for 'confirmed' status
  Config: reasonable_endeavours_factor 0.4 (status "estimated").
- GA residual information flag (NOT a constraint, NOT in decide() verdict, NOT in score):
    if gaResidualTpd != null && gaResidualTpd < tpd × utilisation:
      flags.push({ kind:'info', text:`Mapped GA residual ${r} TPD is below planned output ${o} TPD. Check adjacent GA, trunk cluster or cascade outlets before relying on this GA.` })
  Render flags in the Summary card under a separate "Information" heading.
- Extend the GA-independence test: changing gaResidualTpd from 0 to 100 leaves score, range, gates, constraints and verdict identical; only flags differ.
```

---

## PROMPT 4 — Phase B3: flood and drainage gate (7.3b)

```
Implement B3 from docs/SCORING_REVIEW_7.3.md.

New serverless endpoint api/flood.js (respect concurrency limit 2, cache 30 days, last-good fallback, timeouts like api/soil.js):
- JRC Global Surface Water "occurrence" at the pin and max within 500 m (public tiles/COG; use the same GeoTIFF reader pattern as api/_lib/raster.js).
- Elevation from a public DEM (Copernicus GLO-30 or SRTM COG) at the pin, and the lowest drainage cell within 2 km (lowest elevation along mapped OSM waterways within 2 km if available; otherwise lowest DEM cell within 2 km) → HAND ≈ pinElev − drainElev.
- Return { occurrencePct, maxOccurrence500m, hand, drainDistanceKm, sources[], asOf, ok, partial }.

Gate in sitescore.js:
  flood = 'fail'   if occurrencePct > 10 OR hand < 2
          'review' if 2 ≤ hand < 5 OR maxOccurrence500m > 10
          'pass'   otherwise
  Unknown data → gate ok:null ("flood check pending"), never pass.
  E.flood entered by user ('pass' from survey) overrides 'review' and 'fail'; show both values.
Thresholds in config: flood_gate { occurrenceFailPct:10, handFailM:2, handReviewM:5, bufferM:500 }, status "estimated".
Map: optional layer showing surface-water occurrence within the analysis radius (off by default).
Tests: mock api responses for pass/review/fail/unknown; manual override; failure of the endpoint keeps the rest of the analysis working.
```

---

## PROMPT 5 — Phase B4/B5: digestate balance and stronger downside (7.3b)

```
Implement B4 and B5 from docs/SCORING_REVIEW_7.3.md.

B4 digestate (engine.js + estimation.js):
  digestate_tDay = Σ_i feed_i_tDay × digestateMassFactor_i      // config per feed; default 0.6, napier 0.55, cow_dung 0.8; status "estimated", EPC to confirm
  fomDemand_tYr  = agriAcres(30 km, from land intelligence) × fomApplication_t_per_acre_yr (2) × fomAdoptionShare (0.05)
  coverage       = fomDemand_tYr / (digestate_tDay × days)
  constraints(): material if coverage < 1 ("Digestate market covers X% of output within 30 km; plan storage or disposal cost")
  manure revenue stays 0 in base; add optional disposal cost when coverage < 1:
     disposalCostKg = (1 − coverage) × digestate_tDay × days × fomDisposal_inr_per_t (prior 150) / annualKg
  Show in Costs as a separate row; included in base margin only when coverage < 1.

B5 downside (engine.js line ~119):
  downsideMargin = netPrice × 0.9 + netManure
                   − (known + feed×0.2 + power×0.2)
                   − yieldPenalty   where yieldPenalty = (fixed cost per kg) × (1/0.85 − 1)   // 15% lower output spreads fixed cost
                   − deliveryCreditKg                                                     // excluded in downside (from A2)
                   − pipelineDelayCost                                                    // 6 months at cascade cost for pipeline routes: (cascadeKg − pipelineKg) × 0.5 / years
  Factors in config: downside { price:-0.10, feed:0.20, power:0.20, yield:-0.15, pipelineDelayMonths:6 }.
Tests: downside lower than 7.3a downside for the same inputs; cascade route unaffected by pipeline delay; digestate coverage 0.5 adds disposal cost and a material constraint.
Bump to screening-7.3b (if not already) and update docs.
```

---

## PROMPT 6 — Phase C: investment case (7.3c)

```
Implement Phase C from docs/SCORING_REVIEW_7.3.md as a new pure module src/cashflow.js (no UI changes until tests pass).

Monthly, 15 years from construction start:
- Construction: 12 months, capex drawn 20/30/30/20% by quarter; debt share I.debtSharePct; interest during construction capitalised.
- Ramp-up after COD: utilisation 50% (m1–3), 70% (m4–6), 85% (m7–12), then I.utilisationPct. Config.
- Revenue = kgDelivered × (priceKg + deliveryCreditKg) ; receivables at buyerPaymentDays.
- Opex from engine.js breakdown (cash items only), feedstock purchases by month from the existing monthly purchase plan, inventory working capital.
- Central aid: tranches 25/25/50 using capitalAid(); final tranche at COD + 12 months scaled by achieved 12-month PLF. Before receipt, bridge loan at interestPct + 1%.
- Bank guarantee for early tranches: BG commission 1.5%/yr on outstanding tranche until final verification; cash margin 10% blocked.
- State incentive: annual from year 1 to 5.
- Debt: loanYears with moratorium 6 months after COD, equal principal.
Outputs: project IRR, equity IRR, NPV at 12%, min and average DSCR, peak equity required, payback, break-even feedstock price (₹/t) and break-even utilisation.

Scenarios: base, downside (B5 factors), "ACP not active" (sync price), "subsidy delayed 12 months", "FOM 0 and disposal cost", combined P90 = downside + subsidy delay + pipeline delay.
Decision rule (summary card, not the score):
  eligible = no critical constraint
  verdict "Bankable on screening" if min DSCR (P90) ≥ 1.2 and peak equity ≤ I.availableEquityCr (new input, prior = 15% of project cost + land)
  rank saved sites by equity NPV (base) among eligible ones; tie-break by evidence index, then readiness date.
Tests: hand-checked 15 TPD case; DSCR falls with subsidy delay; IRR finite; no NaN with missing quotes (unresolved priors used).
UI: Costs → "Investment case" table with the six scenarios. Bump to screening-7.3c.
```

---

## PROMPT 7 — Final check

```
Audit all 7.3 changes:
1. npm test && npm run build pass.
2. Grep for hardcoded 0.05237, 110.5, tpd*3, and any ₹/kg literals outside feedstock_library.json; move them to config.
3. Confirm GA residual has zero effect on score/gates/constraints/verdict.
4. Confirm saved 7.2 sites show "Older model — reassess" and reopen cleanly.
5. Run the app at 16.887, 80.243 (MLV-7) and 16.912, 80.401 (Dendukuru), 15 TPD Napier, and write the before/after table (score, parts, margin by route, DSCR) into docs/IMPLEMENTATION_STATUS.md.
6. List every config value with status "verify" so they can be checked against the GOBARdhan handbook.
```

---

# 7.4 prompts (scoring diagnosis, 30 Nov 2026)

Read `docs/SCORING_DIAGNOSIS_7.4.md` first. Keep PROMPT 0 rules. One prompt per run; `npm test && npm run build` after each.

## PROMPT 8 — Route consistency, verified-only scoring price, cascade practicality (7.4a)
```
Implement F1, F2, F3 from docs/SCORING_DIAGNOSIS_7.4.md.
- sitescore.js: Cost & margin uses the route returned by gailRoute() (trunk > CGD > cascade by reach and positive margin), not the highest-margin route. Keep confirmed offtake override. Show the highest-margin route as an info line.
- price-stack.js / engine.js: add scoringPriceKg = energy price + payments whose library status is "verified". Payments with status "verify" go to an "upside" line, an "upside" investment scenario and the price stack, never into economicsFactors(), route selection or the base case. Delivery cost used for scoring = max(0, own delivery cost).
- delivery-model.js: config cascade_practical { maxOutlets: 8, maxWeightedKm: 50, maxVehicles: 6 }. If exceeded: material constraint "Cascade not practical at this scale" and cascade market depth factor = 0. Cascade remains selectable as interim.
- Tests: probe with tap-off 0.84 / 10.2 / 24 km and identical land, water and power must give strictly decreasing Cost & margin; cascade delivery cost never negative in scoring; unverified ₹8 payment changes neither score nor route; 14-outlet plan raises the constraint.
- Bump to screening-7.4a; update ESTIMATION_MODEL.md and IMPLEMENTATION_STATUS.md.
```

## PROMPT 9 — Frozen scales and calibration harness (7.4a)
```
Implement F4 and F12.
- feedstock_library.json economics_scale (₹/kg absolute, [scores 100, scores 0]): margin [40, 5], downside [20, -10], delivery [0, 8], feedstock [22, 40], power [6, 12], capital [15, 35]. Change economicsFactors() to score margin and downside in ₹/kg, not as a share of price.
- New test/calibration.test.js with three synthetic pins (ideal, typical, poor as defined in the diagnosis §3 F12) built from the audit73 fixture. Expected total bands: ideal 80–88, typical 55–68, poor 25–40. Also assert each part stays inside 0–100 and Cost & margin differs by ≥ 5 points between tap-off 1 km and 20 km.
- Add a comment in the library: "Do not re-peg scales to fit outputs; change inputs or recalibrate the harness with a written reason."
```

## PROMPT 10 — Feedstock realism and curve (7.4b)
```
Implement F5 and F6.
- engine.js DEFAULTS.conv: {40: 2} (cropland 2%); grassland 30, shrub 20, bare 60 → 0. Add irrigated_grassland_share 0.5% applied only to zones with canal ≤ 3 km or (groundwater category safe and summer depth ≤ 15 m). Put all shares in the library with status "estimated" and source "user plan ~800 acres; screening adoption share".
- procurement.js: primary radius = 15 km for scoring (config feedstock_primary_radius_km). 25 km is still computed and shown as an extension, with its haul cost.
- Replace land criterion 1−exp(−c/0.8) with piecewise [[0.99,0],[1.0,0.30],[1.5,0.60],[2.0,0.80],[3.0,1.0]].
- Remove the flat cap (0.80/0.95/0.50). Evidence instead sets low = score − 0.25 × (1 − evidence) and feeds evidenceIndex. Bottleneck (coverage < 1, water) stays.
- When leased/contract acres are entered (farmParcels or supply.napier.annualT), they replace satellite potential as a ceiling.
- Tests: grassland-only area gives ~0 supply; 7.5× coverage scores higher than 2.5×; coverage 1.5 gives land factor 0.60; observed land no longer forces 80.
- Bump to screening-7.4b.
```

## PROMPT 11 — Utilisation, ACP horizon, bankability, post-tax (7.4c)
```
Implement F7, F8, F9.
- Library: plf { steady: 0.75, low: 0.50, high: 0.85, rampByQuarter: [0.40, 0.55, 0.65], downside: 0.55, source: "PNGRB CBG pipeline note Nov 2026: 210 functional plants at 44% of capacity; CSE target >75%" }. Use steady PLF as the base utilisationPct prior via put(); existing user override wins. Per-kg fixed costs use actual kg.
- ACP horizon: acp_end "2036-03-31"; months after it use price_schemes.sync_gail unless overridden. Show in the price stack.
- cashflow.js: moratoriumMonths 12 (config). DSCR test on repayment years only: bankable if P90 avgDSCR ≥ 1.30 and minDSCR ≥ 1.10; report year-1 DSCR separately with a note. Add optional post-tax run (tax 25.17%, WDV depreciation 15% plant, 10% civil) reporting post-tax equity IRR.
- Tests: base equity IRR for the audit fixture falls below 40%; P90 decision depends on repayment-year DSCR; post-ACP years use the sync price.
- Bump to screening-7.4c.
```

## PROMPT 12 — Real uncertainty, site-specific capex, ranking view (7.4d)
```
Implement F10, F11, F13.
- estimation.js put() priors with low/high become factors with known:'estimated' and their own band. composite() includes estimated bands in ulow/uhigh. decisionScore = round(lower bound of planning range). Compare ranks by decisionScore; headline shows "84 (planning 72–87)".
- Saved-site inputs: landPriceCr, landAcres, existingKva, existingRoad (bool), existingBuildingsCr (credit), waterSource. capitalKg uses these; existingKva ≥ required kVA → power status "existing connection", connection cost = loadEnhancementFeeLakh (prior 0).
- Compare: rank column, Δ vs best per part, top three ₹/kg drivers of the difference between sites.
- Tests: Site with existingKva 2000 beats an identical site needing a 5 km 33 kV line on power and capital; decision score ≤ point score; ranking uses decision score.
- Bump to screening-7.4d. Re-run the before/after table for Harini Textiles and Penuganchiprolu in IMPLEMENTATION_STATUS.md.
```

---

# 8.0 prompts — Site Netback Model (one metric)

Read `docs/SITE_NETBACK_MODEL_8.md`. It **supersedes 7.4 Prompts 8, 9 and 10** (route choice, scales, feedstock). Prompts 11 (utilisation, ACP horizon, bankability) and 12 (uncertainty, site capex, ranking) still apply; if already done, keep them and wire them into M. PROMPT 0 rules apply, except rule 1: the total score now comes from M, and the five tiles become explanatory ₹/kg tiles.

## PROMPT 13 — Offtake portfolio D (8.0a)
```
Implement section 2 of docs/SITE_NETBACK_MODEL_8.md as a pure module src/offtake-portfolio.js.
- routeTrunk(analysis, I, cfg) → { c, v:1, p, tMonths } using tap-off distance, tap-off status (operational/planned/SV), cluster TPD within 25 km, pipelineRateLakhKm, injectionSkidLakh, CRF, 98-bar compression kWh.
- routeStations(outlets, Q, I, cfg): per-station cost c_j = (2·R_j·truckKmRate + tripFixedCost)/payloadKg + fleet share + 250-bar compression delta; fill by lowest c_j (change cascadeAllocation sort key to cost); core radius 25 km, extended 50 km; return v, c, p (0.85 × fragmentation penalty), station rows.
- routeDcu(points, Q, I, cfg): mother stations, CGS and user-flagged dcu points; capacity bays × 2,700 kg/day; p 0.8 confirmed / 0.4 to be built; +6 months if to be built.
- combine(): interim mix of B/C by cost, pipeShare = p_A × max(0, H − lead)/H over the ACP horizon, D = pipeShare·c_A + (1 − pipeShare)·[v_I·c_I + (1 − v_I)·P].
- Delivery costs use own costs only; verified payments are reduced from P upstream, unverified payments never enter D.
- All constants in feedstock_library.json under offtake_portfolio with status "estimated" and sources.
- Tests: D strictly increases with tap-off distance 1→10→24 km (all else equal); 6 stations at 5 km give lower D than 15 stations at 50 km; Q larger than total station + DCU capacity gives v_I < 1 and D includes the unsold price loss; confirmed DCU lowers D vs to-be-built.
- UI: Supply tab "Offtake portfolio" table (A/B/C: cost, share, probability, start) and the D result. Do not change the score yet.
```

## PROMPT 14 — Feedstock supply curve F with villages, competition, breakeven (8.0b)
```
Implement section 3 as src/feed-curve.js, reusing procurement.js zones.
- Net land per ring = cropland − settlement mask (OSM place buffers hamlet 0.2, village 0.5, town 1.5, city 3 km; residential/industrial landuse; built-up class) − water/forest. Compute the mask area with turf-style circle intersections on the ring grid already used by land-intelligence (no new heavy deps).
- adoptionShare 2% (+0.5% irrigation lead), switchFactor, yield, safetyFactor as today.
- Competitor gravity take per ring (section 3.2) using competition.js plant list; ex-farm uplift 1 + 0.5 × competedShare.
- Delivered price per ring; P_max from P − D − E − W − S − C − targetMargin; dependable, shortfall at 1.3 × P_max; F.
- Constraints: material if dependable < required; critical gate if < 0.6 × required.
- Tests: adding a village buffer reduces net acres; a competing Napier plant 8 km away raises F; all supply within 10 km gives lower F than the same supply at 20–25 km; supply priced above P_max is excluded.
- UI: Feedstock tab cost curve chart (₹/t vs cumulative t, P_max line) and ring table.
```

## PROMPT 15 — Power E, water W, site S in ₹/kg (8.0c)
```
Implement section 4.
- E: add outage cost (library outage_hours by supply type, dg_cost_inr_kwh prior 22) and existing-connection credit (existingKva ≥ required → line cost = loadEnhancementFeeLakh).
- W: pFail by groundwater category, tankerShare (prior 0.5 of demand during failure months), tankerInrM3 (prior 60), canal/river licence override.
- S: landPriceCr, development lakh/acre (prior 2), approach road km × roadLakhKm (prior 40), existingInfraCreditCr (buildings, compound, internal roads, water), approval delay months by state (library).
- Each returns { valueKg, low, high, rows[] } for the waterfall.
- Tests: Harini-like site (2,000 kVA, roads, godowns) has lower E and S than a bare plot needing 3 km of 33 kV and 1 km of road; critical groundwater raises W.
```

## PROMPT 16 — Site Netback Margin M and the new score (screening-8.0)
```
Implement sections 1, 5, 6.
- src/netback.js: M = P − D − F − E − W − S − C with base, low and high (RSS of pessimistic deltas → M_P10).
- siteScore(): total = 100 × clamp((M − M0)/(M1 − M0)), M0 0 and M1 35 from library netback_scale; decisionScore from M_P10. Tiles: offtake lin(D, 0.5, 12), feedstock lin(F, 22, 40), power lin(E, 7, 14), water lin(W, 0.05, 1.5), site lin(S, 1, 6); display only.
- Gates and constraints as today plus the feedstock gate from PROMPT 14. Gates set the verdict regardless of score.
- Compare: rank by decisionScore; columns D, F, E, W, S, M (₹/kg and ₹ Cr/yr); Δ vs best; top three drivers.
- Summary: netback waterfall chart.
- Migration: SCORE_MODEL_VERSION 'screening-8.0'; saved sites show "Older model — reassess".
- Calibration test (update test/calibration.test.js): ideal pin (tap-off 1 km, 6 stations ≤ 10 km, supply all ≤ 10 km at 2× need, safe water, existing 11 kV) decision score 75–90; typical 45–65; poor (tap-off 30 km, stations 50+ km, competitor-heavy, critical water) ≤ 30. Do not tune M0/M1 to pass; fix inputs or report.
- Update ESTIMATION_MODEL.md (new top section) and IMPLEMENTATION_STATUS.md with the Harini vs Penuganchiprolu before/after table.
```

## PROMPT 17 — Audit
```
1. npm test && npm run build pass.
2. Grep: no route choice or score uses status "verify" payments.
3. For pins at tap-off 1, 5, 10, 20 km with everything else fixed, print D, M and score; must be monotonic.
4. For Harini Textiles and Penuganchiprolu, print the waterfall and list the inputs that most change the ranking (one-at-a-time low/high).
5. List every library value with status "estimated" or "verify" that moves M by more than ₹1/kg; these are the field-verification priorities.
```
