# Changelog

## P1 — Site analysis speed (2026-12-20)

- **Concurrency:** static `data/napier/*`, `data/*.json` and snapshots never enter `siteJob`. Live API `siteJob` limit is 6. Napier tiles start at pin open. Abort-on-close is unchanged.
- **Groundwater:** site score uses the CGWB mandal category snapshot immediately (`/api/place?kind=mandal` + `gw_category_ap_tg.json`). Live India-WRIS wells start after place returns, with a 12 s deadline, and update the Water detail panel; final score still uses well trend when the live lookup returns.
- **Progressive verdict:** site score and verdict show as soon as score inputs are in, labelled `Provisional — n sources still loading`. Bankable verdict, loan tester and bank pack stay disabled until money inputs are final.
- **Edge cache:** live APIs keyed at 0.01°, `s-maxage` 7 days + `stale-while-revalidate` 7 days (routes: 1 day). Errors, timeouts and `partial` responses are never cached.
- **Bundle:** site analysis, bank pack and heavy extras load on demand. Point-in-mandal lookup moved to `/api/place?kind=mandal` so the 3 MB boundary file is not downloaded for scoring. Hobby stays at 12 serverless routes. Boot constants keep `feedstock_library.json` out of the initial JS chunk.
- **Rain and livestock deadlines:** 10-year rainfall is fetched through `/api/landcover?kind=rain` with a server retry, so a slow Open-Meteo archive call cannot surface as a browser timeout. A failed livestock Overpass lookup returns HTTP 200 with `partial` and `ok: false`; the panel still shows the source as unavailable.
- **Warm reopen:** the analysis chunk starts loading when the map is explored or a coordinate is typed. Live score inputs start before the first paint. The panel shows `Checking live sources…` until those inputs are in, then scores once instead of rebuilding every tab on the first empty pass.
- **Entry paths while checking:** the checking shell keeps the peek button and every analysis tab, including the Napier land toggle and catchment radius. The pin is written to the URL immediately so Back/Forward still restores sites A then B.
- **Remount chrome:** a public-snapshot refresh reopens the same pin without closing the layers menu, reframing the camera, or blanking the analysis sheet. An empty-map click still asks to leave the site if that refresh lands during the click.
- **Layers menu on refresh:** a same-site remount keeps the header Map layers menu open. Closing that menu hid `#btn-layers`, so a basemap change that started while the menu was open waited until the test timeout.
- **Leave click over land cells:** land screening cells turn on with the site analysis. A map click while analysis is open asks to leave even when the pixel lands on a screening cell.
- **Leave click after an early zoom:** the first analysis render no longer auto-frames the site if the camera already zoomed or panned. That late frame put Madhira under the Sri Sai Filling Station marker, so an empty-map click opened the station card and the leave confirm never appeared.
- **Back/Forward:** changing the pin disposes the previous analysis immediately, so a stale site cannot push itself back into history after Back or Forward.
- **First paint:** the public snapshot refresh starts after basemap tiles load, and waits while an open site is still checking or provisional, so the 3 MB refresh body does not compete with map interactive or restart the measured analysis. Opening a site paints the checking shell before the analysis chunk arrives.
- **Waterfall sizes:** a finished `/api/` or `/data/` response whose resource-timing bytes are missing is sized from the Playwright request. A cache hit that reports a negative body size still counts the positive header bytes. Sizing waits until a post-verdict remount stops adding rows, so a late duplicate is not left at 0.

## 9.4-S1.3 — Entry paths a–m + d2 (2026-12-20)

- **entry-paths:** counted paths are search-place Penuganchiprolu, coords, map-click-analyse, feature-card-analyse, saved-site, direct-url, drag-pin ~2 km, compare-open, leave-and-pick-another, back-forward A/B, basemap-change, radius 25→15, close-reopen, plus d2. Expand/collapse stays as uncounted ui-controls (skip below 1024).
- **assertSiteState:** Decision + numeric score, pin ≤50 m, Napier hex 0 unless toggled, legend vs panel, header/tabs, document overflow, zero pageerror — every path × five viewports. No `isVisible` guards.
- **History:** pin changes `pushState` so Back/Forward restore sites A then B. Opening analysis hides the welcome card.
- **Pin drag:** mouseup after dragging the drop-pin no longer fires a map click that opens Leave analysis. Frame the site once so a later zoom-in for a ~2 km drag is kept. Style-idle overlay rebuild and panel restore no longer reframe the camera.
- **Phone peek:** compact the peek strip so it stays inside the 28dvh snap on 360–390; grab tap raises the sheet. Re-opening the same analysis keeps the raised snap.
- **Camera:** pin-drag re-score no longer auto-frames back to the 25 km ring. Route changes rebuild overlays without reframing.
- **Pin drag:** a slow drop-pin drag no longer opens the 600 ms map long-press menu, which previously swallowed the drag. Pointer-move keeps the pin under the cursor when map mousemove is interrupted.
- **Remount:** live GA / source remounts keep the open analysis tab and the expanded panel width. A remount no longer closes the layers drawer, so a basemap change cannot hang on a hidden Light button.
- **Live render:** analysis HTML is not rewritten while a pointer is down on the panel, so a Napier land click is not lost or flipped by a mid-click re-render. Same-pin remounts keep the per-site Napier toggle; closing analysis still clears it. Site-mode layer registry no longer turns Napier land back off after the user toggles it on.
- **Decision after Compare:** a live source render that lands while a tab click is held no longer leaves the render timer stuck. After pointerup, Decision repaints and shows the score once every source check has finished.
- **Livestock 502 recovery:** `/api/osm?parts=livestock` now uses the same two retries as other live source checks. One retry left a second 502 unrecovered, so the cow-dung source settled unavailable even when a later attempt would have succeeded.
- **Late public-data refresh:** `refreshOnStart` remounts the open site with the pin kept, so the refresh no longer auto-frames and undoes a zoom or pan. That remount was resetting drag-pin zoom, snapping leave-and-pick back to the first site, and moving the drop-pin out from under a drag.
- **Livestock busy window:** a cold `/api/osm?parts=livestock` miss takes one more Overpass pass before returning 502, and the client keeps retrying that 502 until the livestock source check aborts. Two client retries ended while Overpass was still busy, which left the URL at 502.

## 9.4-S1.1 — Cascade ring / legend / entry-paths (2026-12-15)

- **Item 0 (P0):** restore `isPhoneViewport()` (&lt;640) for `framePadding`; keep `isNarrowLegendViewport()` (&lt;1024) for legend only — fixes ReferenceError on every site open. ESLint flat `no-undef`/`no-unused-vars` + CI lint. Smoke/entry-paths fail on any `pageerror` and horizontal overflow.
- **Cascade reach ring:** straight-line radius = `maxOneWayKm / DETOUR.base` (100 / 1.35 ≈ 74 km); label from config; drawn only for `cascade` / `blend-*`.
- **Napier legend radius:** live `analysis.inputs.radius` (I.radius), not a hard-coded 25.
- **entry-paths:** one test per path a–m × 5 viewports (13×5) + d2; shared `assertSiteState`; saved-site via `addInitScript`; FAIL or explicit SKIP table (no soft-pass `isVisible` guards).

## 9.4-S — Map modes stabilisation (2026-12-15)

- **Napier land visibility:** single `napierLandDesired(mode, tab, per-site toggle)` in `napier-visibility.js`. Toggle is session/per-site only — not persisted across sites or reloads. Async `napierGridForPin` callbacks ask that function (no revive from `app.visible._napierLand`).
- **Legend &lt;1024:** floating map legend hidden; collapsible `#panel-map-legend` inside the panel/sheet. ≥1024 unchanged (floating bottom-right).
- **Cascade reach ring:** dashed ring at `CASCADE_PRIORS_90.maxOneWayKm` (100 km, unchanged) labelled “Cascade delivery search reach ≈ N km”; legend also lists “Napier procurement radius 25 km”.
- **Honest smoke:** `ui94-smoke.yml` resolves preview from `deployment_status` / PR-head SHA URL (15 min fail), every PR to `dev` touching `webapp/**`, no `BRANCH_ALIAS` / branch-name gate, bypass secret required. `smoke.spec.js` + `entry-paths.spec.js` use real clicks only (no `?site=` fallback, no synthetic events / forced DOM); console 5xx not filtered.

## 9.3.1 — Sculpted repayment fixed at close (2026-12-14)

- **Sculpted principal** is set once on the **base** CFADS at financial close (weights ∝ CFADS / target cover), then **scaled** so the loan is fully repaid exactly at tenor end — no faster, no balloon.
- Every scenario (base, bad year, tornado, stress) uses that **same fixed principal schedule**. Equal-principal mode unchanged.
- Covers compared after **rounding to 2 decimals** (1.2999 = 1.30).
- Loan schedule card shows interest / principal / balance; balance is ₹0 in the tenor’s final year only.
- `findPassingStructures` re-runs on the corrected engine; passer card shows tenor, debt share, moratorium, covers, equity at close, extra equity vs today.

## 9.3 — Bank release (2026-12-14)

Screening bank pack for AP/TG CBG pins. Selected-route money and score stay aligned.

### Highlights

- **Route labels** always show the **selected** route (never `basisRoute` alone). Pin A Supply: `Trunk + cascade (9 stations)`.
- **Confirmed (policy)** status for published GOBARdhan ACP (valid to Mar 2036), GAIL synchro compression/transport (01.11.2026–30.04.2027), and central grant formula. Counts as Confirmed in `dataConfidence`. GAIL payment lines show `renews <date>`; after that date → Estimate.
- **GAIL scheme price** is a **policy-risk** Money scenario row, not a base-case warning.
- Checks: removed “GAIL written confirmation” of pay rates; added **Register plant under GOBARdhan / GAIL synchro scheme** (not started).
- **Loan structure tester** under Money → Loan cover: debt %, interest, tenor, moratorium, DSRA, equal vs sculpted. **Find a structure that passes** searches tenor 10–20y / mora 6–24m / debt 50–75% / equal|sculpted. DSRA is liquidity only (never inside cover). Bad-year stress unchanged.
- **Bank pack** PDF + Excel from Decision and Money. Cover states model version, data dates, and “screening estimate, not a DPR”. Totals match the Money tab for the selected route.
- Footer: model version + data dates (no CONCEPT / recorded-data replay labels).

### Pin A (MLV-7) reference

- Before: bad-year loan cover ~**0.86×** (not bankable on default structure).
- Route: Trunk + cascade (9 stations).

## 9.1.1 — Fleet capex + bankability fixes

- Total build includes route-engine cascade fleet.
- Bankability fix-it lines when bad-year cover fails.

## 9.1 — Shared route money

- `I.route` selector; score and money on the same route; `routes[]` table.

## 9.0 / 8.9 / 8.x

Earlier screening models; preferences force-migrate to 9.3.
