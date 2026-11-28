# Site feasibility upgrade — 29 November 2026

Implemented in the existing Vite / MapLibre / Vercel application. No accounts or server-side site database were added.

## Behaviour changes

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
2. If the browser snapshot is over six hours old, check public sources in the background. Settings → Refresh public data triggers another check.
3. `/api/refresh` fetches the public GOBARdhan locator and five Megha GIS layers, validates and converts the public records, and returns source-specific outcomes.
4. Successful source groups replace their own public map data, indexes and search. Failures retain the previous data. No user sites are sent to this endpoint.
5. GOBARdhan replaces plants, IP/SVs, radius-derived links and GA context together. Radius proximity does not mean approved cluster membership.
6. For blocked public portal access, Settings accepts a schema-validated official public locator JSON export. Authentication-only cluster membership is never queried.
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
