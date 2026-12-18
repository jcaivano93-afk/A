# Gridiron Edge — Verified Project Status

**Status date:** 2026-12-17  
**Repository:** `jcaivano93-afk/A`  
**Default branch:** `main`  
**Code baseline after active-scope correction:** `8d5dc8c8355777d25a5b0da38a1ec9056dfd7700`  
**Walk-forward correction commit:** `8e34dcbe9b21accc2b1f592f1a0c4907ca561fc4`  
**Source-audit baseline commit:** `b1d33780f713e5ae98c768dbe49d576f6c88cbfe`  
**Purpose:** Current evidence-backed status ledger. This document supersedes stale runtime-status statements in earlier static audits, while preserving those documents as historical records.

## Executive decision

Keep the existing application and nflverse/ESPN pipeline. Do not rebuild. The merged data-integrity work has now passed a live 2026 source audit, and a complete refresh/build/Blob upload has succeeded. The system is not yet a validated prediction product: active prop scope, availability policy, walk-forward diagnostics, matchup intelligence, calibrated probabilities, sportsbook lines, and post-merge scheduled execution still need work.

## Verified completed work

### Merged code

- PR #1: holistic research specification and implementation audit.
- PR #7: data integrity and snap identity crosswalk.
- PR #8: player availability/research-warning separation.
- PR #9: frozen-pregame walk-forward baseline evaluator.
- PR #11/#12: snapshot context caching and lightweight lineup generation.
- PR #13: scheduled pregame freeze execution path.
- PR #17: corrected walk-forward final-score validation (merged after the source-audit baseline).
- PR #18: enforced the approved active prop recommendation allowlist while preserving the broader source-stat catalog.

PR #13 merge commit is the current main baseline: `b1d33780f713e5ae98c768dbe49d576f6c88cbfe`.

### Live source audit

GitHub Actions run [#49984734127](https://github.com/jcaivano93-afk/A/actions/runs/49984734127) completed successfully on the exact main baseline commit on 2026-12-17. The workflow fetched all nine required 2026 source datasets and ran `npm run audit:data`.

Verified audit results:

| Measurement | Result |
|---|---:|
| Player-stat source rows | 14,419 |
| Play-by-play source rows | 36,228 |
| Snap-count source rows | 19,416 |
| Schedule rows | 272 |
| Player records in study | 1,951 |
| Completed regular-season games | 208 |
| Target-game cutoff checks | 272 |
| Pregame cutoff violations | 0 |
| Snap identities matched | 19,416 / 19,416 (100%) |
| Defensive position/metric/team rows | 6,208 |
| Defensive rows with incomplete last-five samples | 0 |
| Missing opponent-game records | 0 |
| EPA opportunity rows | 2,700 verified; 1,876 verified zero-opportunity |
| Longest-reception player-game log mismatches | 0 |
| Player games with receptions but no PBP catch | 0 |
| Catch-count mismatches | 0 |
| Receiving-yard total mismatches | 4 raw; all 4 verified multi-lateral exceptions |
| Unresolved receiving-yard mismatches | 0 |

The four receiving-yard differences were reconciled to official NFL gamebook evidence for multi-lateral plays. They are not unexplained discrepancies. Longest-reception calculations remain based on completed catches, not lateral yards.

The audit's target-game cutoff check included 32,904 eligible game links, included 771 same-week earlier games where permitted, excluded 2,528 same-week later games, and found zero violations.

The frozen pregame record also carries a code identifier: `server.js` writes `VERCEL_GIT_COMMIT_SHA` or `GITHUB_SHA` into `pregameCutoff.modelVersion`, and `automation.freeze` preserves the pick and its target-specific cutoff. The code path is implemented; a real scheduled freeze is still needed to verify the field in an actual frozen entry.

### Full refresh, build and upload

GitHub Actions run [#49984734301](https://github.com/jcaivano93-afk/A/actions/runs/49984734301) completed successfully on the source-audit baseline. After PR #17, the corrected build and Blob upload passed in [run #49996738381](https://github.com/jcaivano93-afk/A/actions/runs/49996738381). After PR #18, the active-scope build and upload also passed in [run #49997807377](https://github.com/jcaivano93-afk/A/actions/runs/49997807377).

Verified in its logs:
- All nine source datasets fetched and validated.
- Full source bundle validation passed.
- Snapshot build completed: 272 scheduled games, 1,951 players, 3 current-week picks, 3 matchup details.
- Compressed snapshot: 0.98 MB.
- Uploaded private Blob objects: raw data (10.08 MB), automation state (0.03 MB), gap state (0.44 MB), and snapshot (0.98 MB).

This verifies a real fetch/build/upload pipeline run. It does not prove the latest main commit is deployed to the public application or that recommendations are accurate.

## Confirmed defects and operational gaps

### RESOLVED IN MAIN — Walk-forward completion logic counted empty score strings as completed

The December 17 pre-fix snapshot reported 272 completed games, while the independent source audit correctly reported 208 completed regular-season games. PR #17 added a shared finite-score check for both target-game completion and historical cutoff completeness, while preserving legitimate 0-0 finals. It added regression fixtures for empty strings, null/missing scores, valid zero scores, and blank-score historical games.

PR #17 was merged as `8e34dcbe9b21accc2b1f592f1a0c4907ca561fc4`. Both the regular test workflow [#49996629201](https://github.com/jcaivano93-afk/A/actions/runs/49996629201) and correctness workflow [#49996629470](https://github.com/jcaivano93-afk/A/actions/runs/49996629470) passed. The post-merge full refresh/build/upload [#49996738381](https://github.com/jcaivano93-afk/A/actions/runs/49996738381) and the subsequent active-scope build [#49997807377](https://github.com/jcaivano93-afk/A/actions/runs/49997807377) both completed successfully. Both live walk-forward outputs report 208 completed games out of 272 scheduled, 208 completed games without frozen predictions, zero cutoff-leakage violations, and zero post-kickoff prediction violations. This verifies the empty-score correction end to end. Both builds show no frozen historical predictions in the restored automation state; the coverage report does not imply any predictions were graded.

### P0 — Availability evidence coverage is insufficient; preserve the approved fail-closed rule

The Week 15 snapshot diagnostic reported 2,588 roster/player-game entries, only 56 eligible players, and 2,532 held for unknown status. The Weeks 1–14 replay log independently counted 33,995 roster rows, 29,485 unknown injury statuses, 995 out, 977 questionable and 30,462 research-review holds.

The user explicitly approved this safety rule: initial recommendations focus on verified healthy/available players; questionable players remain out of recommendations until the near-kickoff recheck; out/doubtful players are excluded; weekly-roster `ACT` is **not** game-day active confirmation. A missing injury row must remain unknown unless another reliable pregame source resolves it. Do not weaken the gate by treating missing data or roster status as proof of health or active status.

The issue to solve is source coverage and verification capacity, not the fail-closed policy itself. The consecutive refresh logs explain a large eligibility swing: the injury source grew from 4,567 to 4,789 rows between the 07:00 and 07:07 UTC refreshes (+222); the Week 15 diagnostic changed from 56 eligible to 268 eligible (+212), with 7 questionable and 3 out. The current counts reconcile exactly across 2,614 roster entries: 268 eligible + 2,336 unknown + 7 questionable + 3 out. This is a source-data update, not evidence that the eligibility gate changed. Improve reliable official status coverage for eligible candidates, then recheck official game-day inactives and late news near kickoff. Preserve distinct states for: unknown/source unavailable, verified healthy/available for initial research, questionable hold, out/doubtful exclusion, and confirmed game-day active/inactive. The current player-news verification queue is capped at six players per game; assess whether that covers the actual leading candidates without exceeding the documented search budget. If status cannot be verified, hold the player and allow a no-pick result.

### RESOLVED IN MAIN — Active candidate generation now enforces the approved prop scope

PR #18 merged as `8d5dc8c8355777d25a5b0da38a1ec9056dfd7700`. It retains the broad source-stat catalog for research but adds a separate active recommendation allowlist. Active candidates are limited to QB passing/rushing, RB/FB rushing/receiving, WR/TE receiving/receptions, and longest reception. Touchdown props, defensive player props, kicker props, targets as standalone picks, longest completion/pass and longest rush are blocked both in `pickGame` and direct `buildCandidate` calls.

The regular test workflow [#49997715681](https://github.com/jcaivano93-afk/A/actions/runs/49997715681) and correctness workflow [#49997715744](https://github.com/jcaivano93-afk/A/actions/runs/49997715744) passed. The post-merge live refresh/build/upload [#49997807377](https://github.com/jcaivano93-afk/A/actions/runs/49997807377) also passed. It generated 15 current-week picks across 16 games and 15 matchup details, then uploaded the 1.33 MB compressed snapshot and durable state. The generator uses the active allowlist; the workflow log does not yet emit a per-market candidate histogram, so the allowlist is verified by code and regression tests rather than a separate runtime market-count report.

### P1 — Historical replay is retrospective reconstruction, not a fully timestamped blind live archive

PR #14 is still an open draft and is not part of main. Its own code and report explicitly state that this is **not a fully blind test or a true walk-forward result**: source files were fetched after target games, so `sourceAsOfKickoff` is false; Weeks 1–10 are development replay with known prior outcome exposure; Weeks 11–14 are not an untouched holdout because the implementation was developed after those games and some outcomes were previously examined. It reconstructs each target study from prior-week completed games and conservatively excludes same-week games where the earlier game's completion time cannot be proven. Target-game stats/PBP/snaps are used only for grading. This is a retrospective diagnostic, not a contemporaneous archived pregame experiment.

Reported PR #14 results:
- 208/208 completed games reconstructed; 142 produced candidates.
- 3,555 candidate records; 3,145 graded.
- Peer-relative top-ranked candidates: 75 hits / 98 graded (76.5%), with 11 missing actuals.
- The same selected candidates score 76.5% under last-five-majority and season-majority baselines.
- Weeks 11–14: 29/37 (78.4%); both simple baselines also 78.4%.
- Measured incremental lift: 0 percentage points.
- The selected set remains 95 unders and 14 yes-only touchdown scorer signals, with zero standard over recommendations.

This does not demonstrate predictive improvement. Keep PR #14 experimental and unmerged. Do not promote its ranker to live recommendations. Any future holdout must be protected from method selection informed by its outcomes.

### P1 — Pregame scheduler has not yet completed a post-merge scheduled run

PR #13 is merged and its execution path is installed. The repository's scheduled-run history currently contains only the pre-merge scheduled run from 2026-12-16. The successful 2026-12-17 refresh and source-audit runs were push-triggered by the merge, not schedule-triggered.

The refresh log's pregame scan found no games in the 60-minute window, so it made zero freeze attempts. It does not verify a real scheduled game freeze. Keep this item open until a post-merge scheduled run produces a real `PREKICKOFF_FREEZE_ATTEMPT` and a verified immutable frozen entry for a target game. A frozen no-pick entry is distinct from a saved player pick.

GitHub documents scheduled events as best-effort and potentially delayed or dropped under load. Do not claim schedule reliability from the cron file alone.

### P1 — Production deployment does not yet prove current-main deployment

Vercel has READY production deployment records, but the latest found was created 2026-12-16 08:29:35.822 UTC, before the current main code changes on 2026-12-17. Its deployment metadata is empty and exposes no commit SHA. The project metadata reports `live: false` and SSO protection enabled for all non-custom domains; the listed domains are Vercel aliases. The successful Blob upload is not itself a Vercel app deployment. Verify the current-main commit is deployed and test the live app/API response before calling the production path verified.

### P1 — Probabilities and sportsbook value are not validated

Current displayed chances are smoothed historical hit rates, not calibrated forward probabilities. The project does not have a verified live sportsbook player-prop line/price feed. Reference thresholds must not be described as current book lines or betting prices.

### P1 — Full holistic matchup intelligence is incomplete

The project has useful player histories, positional defensive aggregates, PBP and limited FTN charting. It does not yet have the complete verified player-archetype, individual-defender, route/coverage, offensive-line/blocking, historical weather, and circumstance-aware matchup model described in the approved research specification. Expose gaps instead of inventing features.

## Open pull requests

- PR #14 — historical replay and candidate-ranking audit: open draft, experimental, no demonstrated lift.
- PR #15 — free Odds Gap sample importer: open draft, local-only, personal/non-commercial restriction, no production integration. Do not expose, redistribute, or commercialize the sample. It is not a full historical market archive or live odds feed.

## Documentation that must be reconciled

Earlier `README.md`, `docs/DATA_PIPELINE_AUDIT.md`, and `docs/IMPLEMENTATION_AUDIT.md` contain historical statements that the full data pipeline and live source audit had not run. Those statements predate the successful December 17 runs and must be clearly superseded by this ledger, while preserving their original audit findings as historical context.

## Agreed next work order

1. Reconcile the documentation and keep this status ledger current.
2. Fix and test empty-score handling in `walk-forward.js`; regenerate accurate coverage.
3. Reconcile the no-injury-record availability policy without falsely declaring players active.
4. Enforce the approved prop scope at candidate generation and add regression tests.
5. Re-run the historical replay only after its grading/coverage and methodology are independently audited; preserve the zero-lift result.
6. Verify the latest main commit is deployed, then verify an actual post-merge scheduled freeze on a real target game.
7. Only after those steps, build additional matchup intelligence and validate its incremental predictive contribution chronologically.

## Working rules

- Preserve the existing project; do not rebuild without evidence.
- Missing is unknown, never a fabricated zero.
- Separate verified facts, corroborated claims, inferences, hypotheses and predictions.
- Freeze all pregame evidence before kickoff; postgame learning never rewrites it.
- No arbitrary weights, forced picks, unsupported probabilities or sportsbook attribution.
- Every material change needs a reason, regression test, reproducible run and measurable result.
- Passing tests and green workflows prove only what those tests and workflows actually cover.

## Temporal provenance audit — Dec 18, 2026

- Added upstream-version provenance to fetched source manifests: exact downloaded-byte SHA-256, GitHub release/asset identity, release publication time, asset creation/update times, and a separate data-period descriptor.
- Pregame source eligibility now requires retrieval time, upstream availability time, verified upstream identity, and matching content digest to all be strictly pre-kickoff. Per-source failure reasons are retained in the frozen cutoff record.
- GitHub release assets can be verified against release/asset metadata. Mutable raw GitHub branch files and unsupported providers remain explicitly unverified.
- Replaced the mutable raw schedule URL with the `nflverse/nflverse-data` `schedules` release asset (`games.csv.gz`). The release tag is mutable, so provenance is based on the exact GitHub asset ID, its creation/update timestamps, and a SHA-256 match. A later asset update remains ineligible for earlier kickoffs. This resolves the schedule-specific raw-branch blocker for newly fetched manifests; it does not solve historical backfill or unsupported provenance for other providers.
- Added regression coverage for later-published versions, unknown publication time, digest mismatch, and retrieval after kickoff.
- Changes are isolated on `fix/temporal-source-provenance`; not merged or deployed. Automated CI has not been run because opening a PR may trigger a Vercel preview deployment, which remains unapproved.


### Historical source archive integrity follow-up
- The existing freeze pipeline already creates deterministic, content-addressed archives of the exact source JSON bundle and stores them in private Blob storage; frozen game evidence references the shared archive hash.
- Fixed source-manifest canonicalization so the hash created from the full fetch manifest matches the projected manifest embedded in each target-game pregame cutoff. The earlier projection omitted upstream provenance fields, which could prevent evidence archival from matching.
- Added a regression fixture containing source publication time, digest evidence, data period, and resolved URL to ensure the canonical manifest retains those fields.
- This protects future freezes. Earlier games without archived pregame source bundles remain retrospective and cannot be certified by this change.
