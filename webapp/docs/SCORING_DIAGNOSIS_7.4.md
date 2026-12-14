# Why every site scores 80+ and the two sites barely separate — diagnosis and 7.4 fix plan (30 Nov 2026)

Reviewed: screening-7.3i (HEAD 02bedb5), the saved compare of Site 1 Harini Textiles (81) vs Site 2 Penuganchiprolu (84), and a probe of `evaluateSite()` with identical land/water/power and only the tap-off distance changed (0.84 / 10.2 / 24 km). No code changed.

## 1. What the probe shows

| Tap-off km | Score | Cost & margin | Offtake | Feedstock | Best route | Cascade margin | Trunk margin | Cascade delivery cost |
|---|---|---|---|---|---|---|---|---|
| 0.84 | 80 | **81** | 88 | 72 | cascade | ₹38.23 | ₹35.03 | **−₹5.08/kg** |
| 10.2 | 77 | **81** | 77 | 72 | cascade | ₹38.23 | ₹31.74 | −₹5.08/kg |
| 24 | 76 | **81** | 71 | 72 | cascade | ₹38.23 | ₹26.88 | −₹5.08/kg |

Being 1 km from the trunk instead of 24 km is worth **₹8/kg (≈₹4 Cr/yr)** on the trunk route, but Cost & margin (30% of the score) doesn't move at all. Only Offtake moves, so the total spread is 4 points.

Investment case at the 0.84 km probe: project IRR 40%, equity IRR 81%, base min DSCR 2.5, but P90 min DSCR 0.58 (year-1 ramp). Your saved sites show the same pattern: equity IRR 76% and "Not bankable".

## 2. Root causes (ranked)

### R1. Cascade wins every site because of an unverified payment, erasing location value
- Cascade delivery cost is **negative** (−₹5.08/kg): the ₹8/kg compression payment plus the ₹1.5/kg transport slab exceed the trucking cost. That payment is `status: verify` and its applicability under ACP is unconfirmed.
- `strategicRoute()` picks the highest base margin, so cascade wins everywhere, and cascade cost hardly depends on the pin.
- The model is inconsistent with itself: the Offtake part uses the GAIL preference **trunk > CGD > cascade** (`gailRoute()`), while Cost & margin uses cascade.
- A 14-outlet, 11-vehicle, 60 km cascade plan is treated as as reliable as a 1 km spur.

### R2. Cost & margin benchmarks saturate
- `economics_scale.margin = [25% → 100, 0% → 0]` was re-pegged in 7.3d when margins were ₹16/kg. After 7.3h/7.3i plus the price stack, margins are ₹35–38/kg (≈37% of price), so most sites sit near the ceiling (your sites: 94 and 94).
- The scales have been re-tuned after each change (7.3d, 7.3h). They should be frozen against reference sites, not moved to fit the latest output.

### R3. Feedstock is pinned to a flat ceiling
- `procurement.js`: feedstock score = `min(cap, composite × bottleneck)` with `cap = 0.80` whenever land data is observed. Any site with satellite land data lands at about 80 (yours: 80 and 80).
- Supply potential uses `conv = {cropland 5%, grassland 30%, shrubland 20%, bare 10%}`. Counting 30% of grassland and 20% of shrub as convertible to *irrigated* Napier inflates supply. Your sites show **7.5×** coverage; your own plan is about 200 leased acres plus 500–600 contract acres.
- The land criterion `1 − exp(−coverage/0.8)` is already 0.96 at 2.5× coverage, so it can't tell 2.5× from 7.5×.

### R4. Utilisation is assumed at 100%, which drives the IRR
- Base utilisation is 100% after a 3-quarter ramp. PNGRB (Nov 2026) reports **210 functional plants running at 44% of capacity**, and industry reporting puts most Indian plants at 20–60%.
- Together with a negative delivery cost and a flat ACP for 15 years, this gives the 76–81% equity IRR.

### R5. The bankability test fails for the wrong reason
- Moratorium is 6 months after COD and the minimum DSCR includes the ramp year, so P90 min DSCR ≈ 0.44–0.58 while the average is above 2.
- The result is a contradiction: very high IRR and "Not bankable". Both are artefacts.

### R6. Planning priors count as known
- "Score range from unresolved inputs 81–81" while evidence is 33/100 (Low). Automatic estimates removed all unresolved factors, so the headline score looks certain when it isn't.

### R7. Real site differences aren't inputs
- Site 1 has 2,000 kVA, roads, godowns, water and a compound for ₹12 Cr/31 acres. Site 2 is ₹<4 Cr/9 acres with no HT power or road. Neither difference reaches the score: power scores distance to a mapped line, and capital uses the same prior at both sites.

### R8. ACP horizon
- ACP is a 10-year framework (FY2026-27 to FY2035-36). The model holds ₹2,110 flat for all 15 years.

## 3. Fix plan — screening-7.4 (weights stay 30/25/25/12/8)

| # | Fix | Formula / rule |
|---|---|---|
| F1 | **One route for score and offtake** | Cost & margin and Offtake both use `gailRoute()` (trunk if tap-off ≤ 25 km and trunk margin > 0, else CGD, else cascade). Best-margin route is shown as information only. Confirmed offtake still overrides. |
| F2 | **Verified-only scoring price** | `scoringPriceKg = ACP energy price + payments with status verified`. Payments with status `verify` are shown as "upside" in the price stack and in the investment upside case, never in the score or route choice. Delivery cost for scoring = `max(0, own delivery cost)`; payments are a separate line. |
| F3 | **Cascade practicality** | Material constraint and cascade-depth factor 0 if `outletsNeeded > 8` or `weightedKm > 50` or `vehicles > 6` (config `cascade_practical`). Cascade stays available as an interim route. |
| F4 | **Frozen economics scales** | ₹/kg absolute: margin ₹5 → 0, ₹40 → 100; downside −₹10 → 0, +₹20 → 100; delivery ₹0 → 100, ₹8 → 0; feedstock ₹22 → 100, ₹40 → 0; power ₹6 → 100, ₹12 → 0; capital ₹15 → 100, ₹35 → 0. Calibration test (F12) locks them. |
| F5 | **Feedstock supply realism** | `conv = {cropland: 2%, grassland/shrub/bare: 0}`. Add +0.5% of grassland only where canal ≤ 3 km or groundwater safe and depth ≤ 15 m. Primary radius 15 km (your rule); 25 km is an extension and costed separately. |
| F6 | **Feedstock curve, no flat cap** | Land factor piecewise: coverage 1.0 → 0.30, 1.5 → 0.60, 2.0 → 0.80, 3.0 → 1.0. Remove `cap = 0.80`; evidence lowers the **low band** (`low = score − 0.25 × (1 − evidence)`) and the confidence, not the point score. Entered leased or contracted acres replace the satellite potential (ceiling, not addition). |
| F7 | **Utilisation prior** | Steady PLF 75% (low 50%, high 85%); ramp 40/55/65% in quarters 1–3. Source: PNGRB Nov 2026 sector average 44%; CSE target > 75%. Downside PLF 55%. Fixed costs are spread over actual kg. |
| F8 | **ACP horizon** | ACP through FY2035-36; afterwards `postSchemePrice = sync_gail` (₹77.4/kg) unless overridden. |
| F9 | **Bankability test** | Moratorium 12 months after COD (config). Test on repayment years: P90 `avgDSCR ≥ 1.30` and `minDSCR ≥ 1.10`. Report year-1 DSCR separately. Add a post-tax view (25.17% tax, WDV depreciation) as an option. |
| F10 | **Uncertainty is real** | Each prior from `put()` with low/high becomes a factor with `known: 'estimated'`: it contributes its own band to `unresolvedRange`. **Decision score = low end of the planning range**; compare ranks by it, and the headline shows `84 (planning 72–87)`. |
| F11 | **Site-specific capex and infra** | Per saved site: land price, acres, existing kVA, existing road, buildings/godowns, water source. `capitalKg` uses the site's land + development + power works; existing kVA ≥ required makes power status "existing connection", and the power-connection cost goes to 0 (subject to a transfer/load-enhancement fee). |
| F12 | **Calibration harness** | Fixed synthetic pins: *ideal* (tap-off 1 km, safe water, 11 kV 0.2 km, 2× realistic supply) should score 80–88; *typical* should score 55–68; *poor* (tap-off 30 km, critical water, 15 km to 33 kV, 1.1× supply) should score 25–40. Test fails if any drifts out of band, so scales can't be re-pegged silently. |
| F13 | **Relative ranking view** | Compare adds: rank by decision score, Δ vs best per part, and the top three ₹/kg drivers of the difference (e.g. "trunk spur 0.96 vs 11.7 km: +₹3.3/kg"). |

**Expected effect (rough):** with F1+F2, Site 2's Cost & margin uses trunk (₹35.0 incl. inferred ₹2, ≈₹33 without it) vs Site 1 trunk at 11.7 km (≈₹31.7 → ≈₹29.7), a gap of about ₹3.3/kg. F5–F7 cut feedstock coverage to about 1.5–2.5× and margins by about ₹6–9/kg (75% PLF). Totals should fall to the 55–75 band, with Site 2 clearly ahead on route and Site 1 ahead on infrastructure (F11). Equity IRR should land around 18–30%, with bankability decided on repayment-year DSCR.

## 4. New features worth adding after 7.4

1. **Best-pin finder within a parcel or radius:** run the scan grid used in 7.3d and return the top 5 pins that clear the setback and flood gates.
2. **Napier ratio sensitivity:** 22 t/t base, 28 t/t downside (late-harvest lignin), shown in sensitivity and the P90 case.
3. **Cluster builder:** list registered plants within 25 km of the chosen tap-off with TPD and status, and show combined TPD vs the 20 TPD cluster preference.
4. **Evidence to-do list ranked by score impact:** for each unresolved or estimated input, show how many points its low/high moves the decision score.
5. **Lender pack export:** DPR-style tables (capex, means of finance, P&L, DSCR by year, sensitivity) from the investment case.
