# CBG Atlas — Scoring review and 7.3 upgrade plan (29 Nov 2026)

Status: **review and plan only. No code changed.** Current model: `screening-7.2` (`src/sitescore.js`, `src/engine.js`, `src/estimation.js`, `src/procurement.js`, `src/delivery-model.js`). Tests: 157, all pass on the Mac (one failure in the review VM is a missing native rollup binary, not a code fault).

Read with: `docs/IMPLEMENTATION_STATUS.md`, `public/docs/ESTIMATION_MODEL.md`.

---

## 1. What the app is today

**Data sources (live or bundled)**

| Area | Source | Used in score? |
|---|---|---|
| Plants, IP/SV tap-offs, GA intake/committed/residual | GOBARdhan public locator (`/api/refresh`, `data/gobardhan/*.csv`) | Plants + tap-offs yes; GA residual **display only** |
| CGD stations, CGS, mother stations | Megha GIS (live), BGL/Torrent/MNGL/AGP (bundled, manual) | Yes (cascade depth, CGD access) |
| Trunk pipelines | Schematic GeoJSON (PIL/GAIL/GITL, ±2–5 km) | Yes (tap-off distance) |
| Land cover / crop area | Annual imagery server-side, ESA S3 fallback | Yes (Napier procurement) |
| Groundwater | CGWB, TG GWD, APWRIMS, India-WRIS, CGWB 2025 category | Yes (water, irrigation) |
| Soil | SoilGrids WCS pH | Context only |
| Power | OSM 11/33 kV lines and substations, TG/AP supply rules and tariffs | Yes |
| Settlements | OSM | Setback gate |
| Roads | `/api/routes` driving matrix | Haul + cascade distance |
| Climate | Open-Meteo (rain, ET0) | Irrigation demand |
| Industries | TGRAC, APIIC, 544-record snapshot, OSM | Reference only (no score bonus) |
| AI research | OpenAI/Anthropic, passcode-gated | Cannot change scores automatically |

**Score structure (screening-7.2)**

`Total = Σ weight × part` with parts: Cost & margin 30, Gas offtake & route access 25, Feedstock & land 25, Plant water 12, Power 8. Unresolved factors sit at 0.5 with a 0–1 band. Separate outputs: evidence index, constraints, verdict (`decide()`).

## 2. Strengths — keep these

1. Three outputs kept apart: score, evidence completeness, critical constraints. A high proximity score cannot override a gate.
2. Unresolved ≠ zero; ranges and "tier could change" are shown.
3. Economics on all three routes (cascade / CGD / trunk); delivery cost counted once.
4. Napier is scored from spatial procurement (land, irrigation, haul, seasonality, switching), not gross acres.
5. Monthly feedstock purchases with separate inventories per feed.
6. Feed mix is defined by **gas-output share**, so "75% of wet mass ≠ 75% of gas" is already handled.
7. Usable cascade payload is physics-based (250 → ~20 bar residual), not nominal.
8. FOM revenue defaults to zero.
9. Versioned scores; saved sites from older models show "reassess".
10. Good test coverage and provenance on every source.

## 3. Problems found — ranked by effect on the score

### P0-1. Gas price per kg is overstated by about ₹12.5/kg (≈13%)
- `engine.js`: `priceKg = priceMmbtu × energyMmbtuKg` = 2,110 × **0.05237** = **₹110.5/kg** (net ₹107 after the 3% sales deduction).
- 0.05237 MMBtu/kg comes from the old SATAT/MoPNG conversion (₹1,478 = ₹77.4/kg; that is a gross-calorific basis).
- GOBARdhan states ₹2,110/MMBtu ≈ **₹98/kg** at 95% CH₄ → **0.04645 MMBtu/kg** (a net-calorific basis).
- Effect at 15 TPD × 330 days: ₹12.5 × 4.95 Mkg ≈ **₹6.2 Cr/yr**. Every published margin (e.g. ₹39/kg at MLV-7) is too high by roughly this amount.
- The two bases differ by scheme, so the energy basis must follow the price scheme, not be one constant.

### P0-2. Plant capital prior is about half the real figure
- `estimation.js:192`: `plantCapexCr = tpd × 3` → ₹45 Cr at 15 TPD.
- The app's own library says ₹6.5 Cr/TPD for Napier/straw (CSE 2026); your budget is ₹84 Cr (₹5.6 Cr/TPD); Praj quoted ₹65 Cr for 12 TPD (₹5.4 Cr/TPD).
- Effect: ≈₹39 Cr under-counted → ≈₹5.1 Cr/yr capital recovery (10%, 15 yr) → **≈₹10/kg margin overstated**.

### P0-3. No capital assistance or state incentive in the economics
- `grantsCr = 0`; only a bridge figure is shown. GOBARdhan assistance (up to ₹30 Cr at 15 TPD) and AP/TG 20%-of-FCI incentives are missing.
- Central assistance is the same at every site, so it should not change the ranking — but it changes viability, DSCR and the verdict. The state incentive does differ by site (AP vs TG).

### P0-4. Compression and transport payments are not modelled
- `deliveryCreditKg = 0` everywhere. ACP is stated "excluding compression charges"; GAIL's table pays ₹8/kg (cascade/DCU) and ₹2/kg (CGD tie-in), plus transport bands above 50 km. This favours pipeline vs cascade differently from today.

P0-1 to P0-4 partly offset each other (price too high, capex too low, no subsidy, no compression pay), which is why outputs look plausible. They must be fixed together.

### P1-1. Nearby CBG plants don't reduce feedstock supply
- Nearby plants raise "GAIL cluster potential" (positive) but never reduce available feedstock (negative). `competingSupplyPct` is a manual input defaulting to 0, even though GOBARdhan gives each plant's TPD, feedstock and status.

### P1-2. Offtake firmness is not represented
- "Accepted buyer quantity" is unresolved 0.5 everywhere until entered, so it cannot differentiate sites.
- GA residual is excluded by your earlier instruction. The ChatGPT input points out that the handbook makes **firm** tripartite arrangements the only route to assured offtake, and that residual = intake capacity − firm commitments. **This needs your decision (§6).**

### P1-3. Missing physical gates
- Flood, title and protected land are manual pass/fail only. No flood or drainage data is fetched, which matters on the Krishna/Munneru belt.

### P1-4. Digestate is not balanced
- No FOM volume vs farm-demand check. A Napier plant produces a large digestate volume; if it can't be sold, it is a cost.

### P2 (smaller)
- Downside case is price −10%, feed and power +20%. Add yield −15% and a 6-month pipeline delay.
- No price escalation is correct; keep it and state it.
- Cluster radius 25 km from the tap-off vs the portal's 75 km cluster radius: keep 25 km for scoring, show 75 km as context.

## 4. Upgrade plan — blend, don't replace

Principle: **keep the 5 parts and their weights (30/25/25/12/8)**, so saved sites, compare and UI keep working. Fix inputs (P0), add new data as **constraints and economics inputs** rather than new weighted parts. Bump `SCORE_MODEL_VERSION` to `screening-7.3`; old saves show "Older model — reassess" through the existing mechanism.

### Phase A — correctness (P0), small and safe

**A1. Price scheme config** (`public/data/feedstock_library.json` → new `price_schemes`; read in `engine.js`)
```
price_schemes:
  acp_gobardhan: { inrPerMmbtu: 2110, mmbtuPerKg: 0.04645, refKg: 98,   status: verified }
  sync_gail:     { inrPerMmbtu: 1478, mmbtuPerKg: 0.05237, refKg: 77.4, status: verified, validTo: 2027-04-30 }
default scheme: acp_gobardhan; fallback: sync_gail (scenario "ACP not active")
priceKg = scheme.inrPerMmbtu × scheme.mmbtuPerKg      // user override of energyMmbtuKg still allowed
```
Migration: if a saved scenario has `energyMmbtuKg == 0.05237` and `priceMmbtu == 2110`, treat it as the old default and recompute (flag "price basis corrected").

**A2. Delivery payments by route** (`delivery-model.js`, `engine.js`)
```
compressionPay = { cascade: 8, dcu: 8, cgd: 2, trunk: 2 }   // ₹/kg, status: VERIFY under ACP
transportPay(km) = km<=50 ? 0 : km<=75 ? 1.5 : 2.5         // cascade only
deliveryCreditKg(route) = compressionPay[route] + transportPay(roadKm)
base case: include; downside case: exclude
```

**A3. Capital prior by feed mix** (`estimation.js:192`)
```
crPerTpd = Σ gasShare_i × capex_cr_per_tpd[i]       // library: napier 6.5, paddy_straw 6.5, default 5.0
plantCapexCr = tpd × crPerTpd ; range ×0.8 to ×1.25
```

**A4. Capital assistance and state incentive** (`engine.js` finance block; not in the score's capital element)
```
mainAid      = min(1.25 × eligibleTPD, …)                       // ₹ Cr
machineryAid = min(0.5 × approvedMachineryCr, 0.75 × TPD)
centralAid   = min(mainAid + machineryAid, 30)                  // 0 if liquid-feed share > limit
tranches     = 25% @ milestone1, 25% @ milestone2, 50% @ PLF test
finalTranche = 50% × centralAid × f(PLF): PLF≥75% → 1; 50–75% → (PLF−50)/25; <50% → 0
stateAid     = min(0.20 × FCI, 1.0 × TPD) paid over 5 years post-COD   // AP / TG
```
Score: capital element stays on **gross** capex (site-neutral). Add the annualised **state** incentive as a ₹/kg credit in Cost & margin because it differs by state. Central aid goes into DSCR, funding, peak equity and the verdict.

**Tests to add (Phase A):** ACP 15 TPD gives ₹98/kg gross; sync scheme gives ₹77.4/kg; cascade credit ₹8 at 40 km and ₹9.5 at 60 km; Napier 15 TPD capex prior ₹97.5 Cr; aid capped at ₹30 Cr; PLF 60% gives 40% of the final tranche; old-default migration.

### Phase B — data-driven additions (P1)

**B1. Feedstock competition from registered plants** (`procurement.js`, `analysis.js`)
```
for each GOBARdhan plant p within (R_supply + R_p) km, p ≠ own plant:
  statusWeight = operational 1.0 | under construction 0.7 | planned/registered 0.3
  feedMatch    = share of p's feedstock that matches ours (from portal feedstock text; unknown = 0.5)
  overlap      = lens-area(R_supply, R_p, distance) / area(R_supply)     // R_p default 25 km
  competingT  += p.tpd × t_per_tpd(feed) × days × statusWeight × feedMatch × overlap
competingSupplyPct_auto = min(60, 100 × competingT / grossSupplyT)
competingSupplyPct = max(user value, auto)           // user value only if larger; show both
```
Napier also competes with dairy fodder: add livestock density (Livestock Census, district) as a switching factor input to `switchFactor`.

**B2. Offtake firmness** — see decision in §6. Recommended minimal version that respects your rule:
```
arrangement ∈ { firm, reasonable_endeavours, none }   (user-entered, default none)
Accepted buyer quantity factor:
  firm → acceptedShare ; reasonable_endeavours → 0.4 × acceptedShare ; none → unresolved 0.5
GA residual: still 0 weight in the score. Added as an information flag only:
  "Mapped GA residual X TPD < output Y TPD; check adjacent GA or trunk route."
```

**B3. Flood and drainage gate** (new `/api/flood` or client fetch)
- Sources: JRC Global Surface Water occurrence (30 m), DEM for height above nearest drainage, Bhuvan flood hazard maps where available.
```
flood = fail     if GSW occurrence at pin > 10% or HAND < 2 m
        review   if 2 m ≤ HAND < 5 m or within 500 m of mapped river/flood area
        pass     otherwise
```
Gate only (never weighted). Manual "pass" overrides once a survey is entered.

**B4. Digestate balance** (`engine.js`)
```
digestate_tDay  = Σ feed_tDay × (1 − VS destroyed share)            // after dewatering; default 0.6 of input mass, EPC to confirm
fomDemand_tYr   = agriAcres(30 km) × 2 t/acre/yr × adoption 5%
coverage        = fomDemand_tYr / (digestate_tDay × days)
constraint (material) if coverage < 1; revenue stays 0 in base
```

**B5. Stronger downside case**
```
downside = price −10%, feed +20%, power +20%, yield −15%, pipeline delay 6 months (cascade meanwhile), compression pay excluded
```

### Phase C — investment case (later)
Monthly 15-year cash flow is mostly there (`engine.js`). Add: subsidy receipt dates and bridge interest, BG charges, PLF-dependent final tranche, equity IRR, peak equity, P90 scenario set. Decision rule: rank by equity NPV among sites with no critical constraint and min DSCR ≥ 1.2 in the downside case.

## 5. Expected effect on today's numbers (rough, 15 TPD Napier, trunk route)

| Change | Margin effect |
|---|---|
| A1 price basis (₹110.5 → ₹98) | −₹12.1/kg net |
| A3 capex ₹45 Cr → ₹84–97.5 Cr | ≈ −₹10 to −₹14/kg |
| A2 pipeline compression pay ₹2 | +₹2/kg |
| A4 state incentive (annualised) | ≈ +₹1/kg |
| **Net** | **≈ −₹19 to −₹23/kg** (e.g. ₹39 → ≈₹16–20/kg) |

Central capital assistance (≈₹30 Cr) then restores roughly ₹7–8/kg in the financing view, but not in the site-neutral score. Ranking between sites stays similar; absolute margins and verdicts drop, which is the accurate result. Recalibrate `ECONOMICS_SCALE.margin` only after seeing real distributions (do not tune it to make scores look good).

## 6. Decisions needed from Yeswanth

1. **GA residual / firm offtake:** keep excluded from score (current rule) and add only an information flag (recommended), or let a firm arrangement change the score?
2. **Compression pay under ACP:** include ₹8/₹2 in the base case (recommended, flagged unverified) or only as upside?
3. **Capex prior:** use ₹6.5 Cr/TPD library value, or your ₹84 Cr budget as the prior for 15 TPD?

## 7. Data to fetch / verify online

| Item | Source | Why |
|---|---|---|
| GOBARdhan handbook / guidelines PDF | gobardhan.gov.in / MoPNG | Verify aid split, tranches, PLF test, residual method, take-or-pay, liquid-feed exclusion |
| GAIL CBG–CGD table | gailonline.com/cbgModalitiesPricing.html | Compression and transport pay, validity dates |
| AP ICE Policy, TG Clean & Green Energy Policy 2025 | state portals | 20% FCI cap and payout |
| JRC Global Surface Water, DEM (HAND) | Google/AWS public tiles | Flood gate |
| Livestock Census 2019 (district) | DAHD | Napier fodder competition, dung supply |
| Agriculture census / district crop area | DES / state agri dept | Digestate demand |

## 8. Safe implementation rules for Cursor

- One phase per branch; `npm test && npm run build` must pass before merge.
- Bump `SCORE_MODEL_VERSION` once per phase; never silently rescore saved sites.
- No new weighted part. New items go in as constraints, gates or ₹/kg economics inputs.
- Every new constant goes into `feedstock_library.json` with `value, unit, source, confidence`.
- Keep live concurrency at two jobs/upstream operations per instance.
- Do not restore manual-input requirements; new inputs get planning priors with ranges.
