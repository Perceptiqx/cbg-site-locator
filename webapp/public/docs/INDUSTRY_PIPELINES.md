# Industry and utility ingestion pipelines

The industry pipeline separates public factory/plot leads from confirmed residue supply, buyer acceptance and sanctioned power. The map remains clean until Industry intelligence is enabled for the selected pin. Public business records can be cached/shared; users' candidate sites remain browser-local.

## Live connectors

- /api/industries?lat=...&lon=...&r=25&state=Telangana&district=Khammam combines TGRAC industrial plots, APIIC plots, OCMMS public consent reports, Udyam and authorised FSSAI/operator feeds with the deployed snapshot.
- TGRAC uses returnIdsOnly then explicit 200-ID batches. This avoids the older ArcGIS server ignoring resultOffset/resultRecordCount. Requested fields exclude contact, owner-identity and demographic fields.
- APIIC uses bounded WFS 2.0 spatial queries, count/startIndex pagination and a repeated-page guard. Truncation is disclosed. Industrial plot vertices are labelled representative boundary points, not factory gates.
- OCMMS reads only public report tables after district resolution. CAPTCHA/login/session-only content is not bypassed. Unavailable/schema-changed reports retain last-good data. Consent addresses may be registered offices; rows without factory coordinates are not plotted.
- Udyam resource 8b68ae56-84cf-4728-a0a6-1be11028dea7 uses published State/District filters with 1000-row pages, response validation and a 3000-row limit. Configure DATA_GOV_API_KEY server-side. The published sample key was used only for schema verification, is not stored in source, and is not used by the app. No key means needs-key, not a pretend complete inventory.
- FSSAI_INDUSTRY_FEED_URL and INDUSTRY_DISCLOSURES_FEED_URL accept administrator-configured HTTPS JSON arrays or {records:[]}. These must be authorised exports. No visitor-supplied endpoint is fetched. Without access, status says needs-access and the bundled research references remain.
- /api/industries?kind=utilities queries advertised APIIC substations/lines, gas and industrial-water layers. The CPDCL line endpoint shown by the viewer does not exist and is deliberately not requested. Geometry-based distances and explicit multi-voltage tags feed the existing connection-budget model. Gas/water map context does not prove access or allocation.

At most two source jobs and two upstream operations execute per instance. Each API request has a 40–42 second budget. Successful per-source context caches last six hours; stale recovery is labelled. In-flight deduplication prevents identical jobs. Source timestamps and fetch timestamps are distinct; a successful fetch never becomes a claimed survey date.

### data.gov.in registry and integration check

`shared/datagov-registry.js` lists the candidate resources: Udyam units, Udyam district totals, crop production, irrigated area by source, classified land use, daily district rainfall and Groundwater Resources 2025. Each entry has its expected fields, dedupe key, units, maximum age and spatial resolution. All entries are `verified:false` until a real key confirms them.

`api/_lib/datagov.js` handles every call. It uses the server-side `DATA_GOV_API_KEY` only and never retries an authentication failure. It scrubs the key from errors and logs, and applies bounded retries with backoff for 429 and 5xx responses. Results are cached for six hours, and a last-good copy is returned as `outdated` when the source fails.

Admins can open `/api/industries?kind=datagov` (research passcode session required) to see configuration, authentication, schema, date and pagination checks for each resource. It never returns records or the key. A connector is reported operational only when authentication passes, the expected fields are present and records come back. HTTP 200 alone does not count.

As of 29 November 2026 there is no `DATA_GOV_API_KEY` in this project, and the earlier screenshot credential returned 403. An unverified third-party report says `api.data.gov.in` stopped accepting connections on 30 September 2026. Verify this with a real key before relying on it.

### Concurrency

The "two jobs and two upstream operations" limit applies **per serverless instance**. It is not a deployment-wide limit: Vercel can run several instances at once, and each has its own cache and limiter. A deployment-wide limit would need a shared store such as Redis or Upstash. The project uses all 12 Hobby-plan functions, so new checks reuse existing routes (`kind=` parameters).

## Maintainer snapshot pipeline

Run from webapp, with Node 22+:

    npm run industry:refresh -- --lat 16.92 --lon 80.36 --radius 50 --state Telangana --district Khammam

Or --contexts /absolute/path/contexts.json with an array of {lat,lon,r,state,district}, max 24. Catchments are processed sequentially. Output defaults to public/data/industry_snapshot.json. The file is replaced atomically; only complete refreshed source/catchments replace previous records. Failed and limited sources retain last-good rows. Review and commit the resulting diff before deployment.

Authorised CSV/JSON exports can join the same pipeline:

    npm run industry:refresh -- --lat 16.92 --lon 80.36 --state Telangana --district Khammam --imports /absolute/path/import-manifest.json

The manifest is an array of {path,sourceId,sourceUrl,sourceDate}. Supported sourceId values: tgrac, apiic, ocmms, udyam, fssai, disclosures. JSON files may contain {records:[]}, GeoJSON features, or arrays. CSV supports quoted commas/newlines. Require an HTTPS provenance URL and dated export. Identity numbers, owner phone/email and demographics are not retained. No arbitrary public write endpoint exists.

Normalised import fields: name/EnterpriseName, activity/Activities/line_of_ac, address/CommunicationAddress, state, district, status, longitude+latitude or GeoJSON geometry, sourceDate, capacity_tpd, procurable_tpd, supply_confirmed. Only explicit typed booleans count as confirmation. Capacity and unconfirmed surplus never become availability by themselves. Do not treat industrial plot extent as cultivated acres.

## Decision integration

Industry cards expose category, likely residue stream, buyer/supplier role, operating/allotment status, location precision, source date, provenance and available published quantities. Unknown quantities remain unquantified; plant engineering estimates continue automatically. Published sugar TCD and oil-palm TPH FFB capacities receive clearly labelled gross-generation scenarios: 3–4% cane mass as press mud (3.5% base), or 16–20 processing hours × 0.55–0.75 m³ POME/t FFB (20 hours × 0.65 base). These are project planning allowances, not measured or available quantities, and never enter confirmed supply scoring. A feed mill does not establish poultry-litter supply; a dairy processor does not establish dung supply. Inactive/proposed/vacant records cannot inflate eligible-lead counts.

Mapped government 11/33 kV candidates can replace the generic connection-distance scenario in the existing power model. Feeder headroom and sanction remain unconfirmed. Nearby industries never prove voltage. Industry counts, plot areas and gross rated throughput add no feedstock/offtake score points and do not automatically overwrite procurement quantities. GA residual remains information-only.

## Operational limits

The current cache is per serverless instance; the deployable snapshot is the persistent public baseline. There is no shared PostGIS or globally distributed queue configured. The CLI is the reproducible pipeline for durable updates. Large statewide imports require paging/batching and review, rather than thousands of geocoding calls on each pin. No recurring deployment schedule is enabled implicitly. FSSAI/OCMMS/UDYAM field availability and departmental reuse terms can change.
