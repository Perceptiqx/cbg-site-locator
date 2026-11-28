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

Source: OSM tagged lines, cables and substations. Preserve multiple voltages (e.g. 132/33 kV); only explicit 11 or 33 kV terminals establish a mapped screening candidate. Unknown voltage remains unknown. An industry is a weaker network lead, not proof of HT capacity or permission to connect.

Whole-plant electricity = 0.9 kWh/kg CBG (0.65–1.2). Estimated kVA = daily kWh / 24 / 0.7 load factor / 0.9 power factor. Route = candidate straight-line distance × 1.35. An industrial lead uses distance × 1.5. No candidate: explicit 5 km route scenario, 0.5–15 km range, not an asserted local line. Tariff ₹7/kWh (5.5–10), demand charge ₹450/kVA/month (250–700): **project planning rates**, not approved state tariffs.

Overhead-line allowance: ₹10 lakh/km at 11 kV (6–20); ₹18 lakh/km at 33 kV (12–35). Fixed transformer/protection/bay/deposit allowance = ₹25 lakh + ₹2,500/kVA. These are project budget assumptions, not an extracted DISCOM installed-work quotation. APCPDCL FY2025–26 cost data provides a dated material/scope reference; it does not prove the model's composite per-km rates. Applying this reference in Telangana is a transferred benchmark with low confidence. Reinforcement, crossings, underground cable, rights of way and utility works may greatly increase cost.

Power access score: mapped candidate 0.85 × max(0, 1 − route km / 15); industry 0.4 × same factor; unmapped prior 0.22. Multiply by 1 − 0.3 × min(1, connection capital / EPC capital / 0.1). These are versioned screening judgements. Actual feeder headroom, applicable voltage, sanctioned demand and route remain unconfirmed until recorded separately.

## Delivery, economics and evidence

Cascade road km = nearest operational CNG/mother distance × 1.35 (25 km straight-line fallback). Payload 500 kg (350–750), vehicle running cost ₹40/km (25–65), ₹300/trip handling (100–800), cycle round trip at 35 km/h + 2 hours handling. Fleet allowance ₹12 lakh per required working vehicle per year, separate from running cost. Additional delivery compression 0.1 kWh/kg (0.05–0.2), requiring EPC cost-boundary review. All are generic unquoted assumptions. No buyer acceptance is inferred.

Pipeline route = listed tap-off distance × 1.4 (25 km straight-line fallback); ₹60 lakh/km (30–120), injection skid/tie-in ₹150 lakh (75–300), 2% annual capital maintenance and 12-month lead time (6–24). No operator allocation, accepted pressure, route or commissioning promise is inferred.

Other generic project budget priors: EPC/civil ₹3 crore/TPD (2–4), land/access ₹2 crore (0–6), working capital ₹0.15 crore/TPD (0.08–0.30); annual labour ₹4 lakh/TPD (2.5–6), maintenance 2% of EPC capital (1–4%), other operating allowance ₹2 lakh/TPD (1–4). Feedstock purchase prices use the bundled library; haul ₹4/t-km (2–7), average catchment distance 0.65 × radius (0.3–1). These are **not source-backed vendor quotations**. Do not treat any displayed profit as guaranteed. The planning cost range varies cost assumptions together while holding output/mix fixed; it is sensitivity, not probability. Subsidies and buyer acceptance stay unconfirmed and are not manufactured to make economics attractive.

Offtake and feedstock remain equally weighted at 35% each; plant water 20%, power 10%. GA residual capacity contributes **zero** to score, verdict and readiness. Each component displays weighted points and its basis. Overall score bands are planning sensitivities, not calibrated likelihoods. Missing confirmations keep evidence confidence low. Exports retain model version, per-input provenance, ranges, observation dates, score history, assumptions and evidence.

## Automatic AI enrichment

After one successful passcode unlock, an expiring signed HttpOnly/Secure/SameSite cookie enables automatic research on new pins for eight hours. Browser raw passcodes are not persisted. The server retains same-origin checks, per-instance hourly rate limits, concurrency limits, duplicate-job protection and bounded cache. OpenAI remains the default configured lower-cost provider; it is not silently replaced by another provider when credit is unavailable. Billing failure pauses requests for ten minutes, while deterministic estimates keep working.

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
