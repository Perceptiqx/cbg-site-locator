# Site Netback Model 8.0 — one metric for site selection (30 Nov 2026)

Builds on `SCORING_DIAGNOSIS_7.4.md`. It replaces the weighted-average Cost & margin and Offtake parts with **one money metric**.

## 1. The idea

Every site factor is turned into **₹ per kg of CBG produced**. Weighting then comes from money, probability, time and volume share, not from judgement percentages.

```
Site Netback Margin  M  (₹/kg produced)
  = P                     scoring gas price (verified stack only)
  − D   offtake loss      expected delivery cost + value of unsold gas, all routes combined
  − F   feedstock         delivered feed cost at the dependable volume, incl. shortfall penalty
  − E   power             tariff + connection annuity + outage cost
  − W   water             bore/pumping/treatment + failure-risk tanker cost
  − S   site              land + development − existing infra credits, annualised
  − C   common            EPC capital, O&M, labour (same at every site of the same size)
```

- **Site score** = `100 × clamp((M − M0) / (M1 − M0))` with frozen `M0 = ₹0`, `M1 = ₹35` (library `netback_scale`).
- **Decision score** = the same, using `M_P10`: every prior at its pessimistic bound, combined root-sum-square.
- **Ranking** uses the decision score.
- The five tiles remain as an explanation: each shows its ₹/kg and a tile score = `lin(x, best, worst)` from library benchmarks. Tiles never add up to the total; the total comes from M.
- **Gates still override:** setback, flood, title/protected land, no dependable feedstock, no buyer within reach.

## 2. Offtake loss D — all delivery ways, then combined

Price `P` and output `Q` (kg/day) are the same for every route. Each route `r` has an own delivery cost `c_r` (₹/kg, ≥ 0), a sellable share `v_r` (0–1), a probability `p_r` that it really happens, and a start month `t_r`.

### 2.1 Route A — trunk injection at the nearest MLV / tap-off
```
d          = road km to tap-off (straight × detour if not routed)
spurCapex  = d × pipelineRateLakhKm + injectionSkidLakh            (producer share; 0 for GAIL-built cluster gathering if cluster qualifies)
c_A        = spurCapex × CRF / annualKg + compressorKwh(≈98 bar) × tariff + pipelineAnnualLakh / annualKg
v_A        = 1                                                       (tripartite agreement: up to 100%)
p_A        = clamp( p0 − k × d ) × listedFactor × clusterFactor
             p0 0.95, k 0.03/km, listedFactor: operational tap-off 1.0, planned 0.8, SV only 0.6
             clusterFactor: combined TPD ≥ 20 within 25 km → 1.05, else 1.0      (all library, status estimated)
t_A        = COD + pipelineLeadMonths (prior 18) + 0.5 × max(0, d − 5)
```
Closer to an MLV gives a higher `p_A`, an earlier `t_A` and a lower `c_A`. That is the "ideal site" rule.

### 2.2 Route B — cascades to nearby CGD stations (split across stations)
Candidates: operational CNG stations within `cascadeRadiusKm` (core 25 km, extended 50 km), each absorbing `a_j` kg/day (CNG 1,000; mother 2,000; library ranges).
```
for each station j (road km R_j):
  trips_j/day = q_j / payloadKg
  c_j         = (2 × R_j × truckKmRate + tripFixedCost) / payloadKg            per-km running cost
              + fleetAnnualCost_j / (q_j × days)                               fleet share from cascadeFleet()
              + (kWh/kg at 250 bar − kWh/kg at injection) × tariff             extra compression
fill output Q: sort stations by c_j, give each min(a_j, remaining)             (existing cascadeAllocation, sort by cost not distance)
v_B   = allocated / Q                       (unsold share if stations within 50 km can't absorb Q)
c_B   = Σ q_j c_j / allocated
p_B   = 0.85 (CGD chooses mode; per-station agreement)  × (1 − 0.02 × max(0, stations − 6))   fragmentation penalty
t_B   = COD
```
If all stations are close, `c_B` is small. If 15 stations at 50–60 km are needed, `c_B` rises and `p_B` falls.

### 2.3 Route C — decompression (DC) unit at a mother station / CGS / tap-off
Candidates: mother stations, city gate stations, and any point flagged `dcu: true` (GAIL/CGD DC unit; flag as user-entered until a public list exists).
```
c_C = (2 × R × truckKmRate + tripFixedCost) / payloadKg + fleet share + 250-bar compression delta
v_C = min(1, dcuCapacityKgDay / Q)          dcuCapacity prior 2,700 kg/day per decant bay × bays (prior 2) — EPC/CGD to confirm
p_C = 0.8 if a DC unit is confirmed at the point, 0.4 if only a mother station/CGS exists (DC unit to be built)
t_C = COD (+6 months if a DC unit has to be built)
```

### 2.4 Combine — the delivery portfolio over the ACP horizon
Horizon `H` = ACP months from COD (to FY2035-36), monthly steps.

**Before pipeline (month < t_A), or if the pipeline doesn't happen:** fill `Q` from routes B and C by lowest cost (a DC unit first if cheaper, then stations), giving the interim mix:
```
interim:  v_I = min(1, v_B·p_B + v_C·p_C)      c_I = cost-weighted average of the chosen B/C volumes
```
**After pipeline (month ≥ t_A), with probability p_A:** trunk takes 100%.

```
pipeShare   = p_A × max(0, H − (t_A − COD)) / H
D           = pipeShare × c_A
            + (1 − pipeShare) × [ v_I × c_I + (1 − v_I) × P ]       unsold gas loses its full price
```
`D` is the single offtake number (₹/kg produced). It contains distance, number of stations, DC availability, injection probability and timing.

Offtake tile score: `lin(D, 0.5, 12)` (100 at ₹0.5/kg, 0 at ₹12/kg).

**Illustration** (probe values, rough). Site 2 (tap-off 0.84 km): `p_A ≈ 0.93`, pipeShare ≈ 0.79, `c_A ≈ ₹0.8`, cascade ≈ ₹4.4 → **D ≈ ₹1.6/kg**. Site 1 (10.2 km): `p_A ≈ 0.64`, pipeShare ≈ 0.54, `c_A ≈ ₹4.1` → **D ≈ ₹4.3/kg**. Difference ≈ ₹2.7/kg ≈ ₹1.3 Cr/yr at 15 TPD.

## 3. Feedstock F — supply cost curve with competition, villages and breakeven

### 3.1 Land by distance ring
Rings 0–5, 5–10, 10–15, 15–20, 20–25 km (× 4 sectors, as today):
```
cropland_r   = land-cover cropland acres in ring
settlement_r = OSM place points buffered (hamlet 0.2 km, village 0.5 km, town 1.5 km, city 3 km)
             + OSM residential/industrial landuse polygons + built-up class
net_r        = cropland_r − settlement_r − water/forest/protected
napier_r     = net_r × adoptionShare (2%; +0.5% where canal ≤ 3 km or safe groundwater ≤ 15 m) × switchFactor
supply_r     = napier_r × yield_r / safetyFactor                         t/yr
```

### 3.2 Competing plants take their share first
For each registered plant `k` (status-weighted demand `D_k`, Napier feed match):
```
take_kr = D_k × (overlapArea_kr / dist_kr) / Σ_r'(overlapArea_kr' / dist_kr')      gravity: nearer rings first
supply_r ← max(0, supply_r − Σ_k take_kr)
exFarm_r ← exFarm × (1 + 0.5 × competedShare_r)                                    price rises where competition is high
```

### 3.3 Delivered price by ring and breakeven ceiling
```
p_r        = exFarm_r + 2 × road_r × farmTruckKmRate / farmPayloadT + loadingT      ₹/t delivered
ratio      = napierRatio / (1 − loss)                                               t feed per t CBG
P_max      = (P − D − E − W − S − C − targetMargin) × 1000 / ratio                  ₹/t; targetMargin prior ₹0 (true breakeven) or a DSCR-based margin
sort rings by p_r; take supply until required tonnes
dependable = Σ supply_r with p_r ≤ P_max
shortfall  = max(0, required − dependable)
p̄          = (Σ taken_r × p_r + shortfall × 1.3 × P_max) / required                 shortfall bought at a penalty price
F          = p̄ × ratio / 1000                                                       ₹/kg CBG
```
- Lands under 10 km give a low `p_r`, so a low `F`.
- A large radius raises the marginal price; supply priced above `P_max` doesn't count.
- If `dependable < required`, it is a material constraint. If `dependable < 0.6 × required`, it is a critical gate.
- Feedstock tile: `lin(F, 22, 40)`; also show the cost curve (₹/t vs cumulative tonnes) with the `P_max` line.

`P_max` depends on `D, E, W, S`, so compute those first. F is computed last; a single pass is enough.

## 4. The other factors, the same way

**Power E (₹/kg):**
```
E = kWh/kg × energyTariff + kVA × demandCharge × 12 / annualKg
  + (lineKm × lineLakhKm + bayLakh − existingConnectionCredit) × CRF / annualKg
  + outageHrsYr × averageKw × (dgCostPerKwh − tariff) / annualKg          outage prior: 11 kV rural 300 h/yr, 33 kV 120 h/yr, dedicated feeder 40 h/yr
```
Existing kVA ≥ required → line cost = load-enhancement fee only.

**Water W (₹/kg):**
```
W = (bores × boreCapex × CRF + pumping kWh(depth) × tariff × m³ + treatment ₹/m³ × m³) / annualKg
  + pFail × tankerShare × tankerInrM3 × m³/kg
pFail by groundwater category: safe 0.10, semi-critical 0.25, critical 0.50, over-exploited 0.70 (library, estimated); canal/river licence lowers it to 0.05
```

**Site S (₹/kg):**
```
S = (landPrice + development (levelling, boundary, internal roads) + approach road km × roadLakhKm − existingInfraCredit) × CRF / annualKg
  + delayMonths × monthlyMargin / horizonKg             approvals or land-conversion delay prior by state
```
This is where Harini Textiles' 2,000 kVA, roads, godowns and water show up against Penuganchiprolu's lower land price.

**Common C:** EPC capital, O&M, labour, insurance, from the existing engine. It is the same across sites of the same size, so it shifts M but not the ranking.

## 5. Uncertainty and confidence
- Each input carries `[low, base, high]` from `put()`. `M_P50` uses base values. `M_P10` uses the RSS of each input's pessimistic delta.
- Decision score uses `M_P10`, so a site that is good only on priors ranks below one with evidence.
- Confidence (the evidence index) stays separate and is shown beside the score.

## 6. Output in the app
- **Netback waterfall** per site: P → −D → −F → −E → −W → −S → −C → M (₹/kg and ₹ Cr/yr).
- **Offtake portfolio table:** routes A/B/C with c, v, p, t; interim mix; pipeShare; D.
- **Feedstock cost curve** with the `P_max` line, ring table (net acres after villages, competitor take, price), dependable vs required.
- **Compare:** rank by decision score, Δ ₹/kg per component vs the best site, and the top three drivers.
