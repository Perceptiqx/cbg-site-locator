# Release 9.3 / 9.3.1 checklist

Owner merges `dev` → `main`. Do **not** merge until every box is ticked with evidence.

**9.3.1 addendum:** sculpted principal is fixed from base CFADS at close (shared across scenarios); covers rounded to 2 decimals; loan schedule clears at tenor end only.

## Pre-merge

- [ ] Golden / site-score CI green on the release PR (`dev` → `main`)
- [ ] Pin A (MLV-7 / fixture A) numbers recorded:
  - [ ] Selected route label: `Trunk + cascade (9 stations)`
  - [ ] Bad-year loan cover today ~**0.86×** (not bankable on defaults)
  - [ ] Base loan cover and margin match Money tab
  - [ ] Loan structure search: 3 passers **or** “None in range” (recorded in PR)
- [ ] Bank pack PDF + Excel download; totals match Money (margin, covers, equity at close, total build)
- [ ] Phone-width (~390px): Decision, Money (loan tester), Supply route label readable
- [ ] Live sources: no CONCEPT / recorded-data replay labels in footer; footer shows model **9.3** + data dates
- [ ] Policy lines: ACP Confirmed (policy) to Mar 2036; GAIL pay shows `renews 2027-04-30`
- [ ] Checks: “Register plant under GOBARdhan / GAIL synchro scheme” present; no “GAIL written confirmation” of pay rates
- [ ] Smoke on https://dev-atlas.perceptiqx.com after squash-merge to `dev` (before promoting to main)

## Rollback

Redeploy the previous `main` deployment on Vercel (Promote previous production deployment). No data migration required — sites remain browser-local.

## Deploy path

1. Squash-merge feature PR → `dev` (done in Step 6).
2. Smoke `dev-atlas.perceptiqx.com`.
3. Open this Release PR `dev` → `main` (Step 7) — **owner merges**.
4. Production: `atlas.perceptiqx.com` deploys from `main`.
