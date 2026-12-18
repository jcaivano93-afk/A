# Gridiron Edge — Verified Project Status

**Status date:** 2026-12-18  
**Repository:** `jcaivano93-afk/A`  
**Default branch:** `main`  
**Current main code baseline:** `aa1b8b29c24a82cd6049a3378f4678803aba21c9` (PR #61)  
**Previous main baseline after recommendation API-scope correction:** `a9752d2fa40bc8b398b593102b73ee1680fef518`  
**Candidate-generation scope correction:** `8d5dc8c8355777d25a5b0da38a1ec9056dfd7700`  
**Walk-forward correction commit:** `8e34dcbe9b21accc2b1f592f1a0c4907ca561fc4`  
**Source-audit baseline commit:** `b1d33780f713e5ae98c768dbe49d576f6c88cbfe`  
**Purpose:** Current evidence-backed status ledger. This document supersedes stale runtime-status statements in earlier static audits, while preserving those documents as historical records.

## Executive decision

Keep the existing application and nflverse/ESPN pipeline. Do not rebuild. The December 17 live 2026 source audit and refresh/build/Blob upload succeeded on their then-current baseline. Since then, the active market scope, API filtering, target-specific pregame evidence, official inactive verification, ESPN injury evidence, role discovery, and historical source audits have received additional merged work. The system is still not a validated prediction product: calibrated forward probabilities, verified sportsbook lines/prices, full matchup intelligence, and a real post-merge scheduled freeze remain unproven.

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
- PR #19: applied the active allowlist to local and Vercel recommendation API views without rewriting frozen records or historical grades.
- PR #21: corrected the live-validation phase so it does not imply real picks before a pregame freeze exists.
- PR #22: tightened the active market allowlist by position and added regression coverage for excluded markets.
- PR #23: made scheduled pregame freezes target-specific and evidence-reproducible, with content-addressed source archives and per-game evidence packages.
- PRs #24–25: added emerging-player role discovery and included role-discovery data in production snapshots.
- PRs #27–54: expanded historical replay and betting-universe audits; filtered players using participation evidence; repaired timestamped depth-chart ingestion and identity matching; audited market/source coverage; reconciled longest-rush and two-point-conversion source handling; and added matched-denominator comparisons against simple baselines.
- PR #55: added reason-level availability diagnostics.
- PR #56: added official NFL game-day inactive-report verification before eligibility and freeze.
- PR #57: required current-season inactive evidence published before target kickoff.
- PR #58: fixed cyclic study references in pregame evidence archives.
- PR #59: added the ESPN NFL injury feed as supplemental, timestamped evidence; it does not replace official game-day inactive verification or independently clear a player.
- PR #60: repaired season-long longest-reception evidence using game-aligned, reconciled play-by-play observations.
- PR #61: added incremental targets, receptions, and carries workload signals for research-only role discovery; it does not alter candidate ranking, recommendations, availability, or frozen picks.

PR #13 merge commit `b1d33780f713e5ae98c768dbe49d576f6c88cbfe` is the historical baseline for the original source-audit work, not the current main head. The current `main` head is PR #61 merge commit `aa1b8b29c24a82cd6049a3378f4678803aba21c9`; PR #60 was merged immediately before it as `92e0f20af1710a12b38cd12202122664c9a3fad3`.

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

## Post-audit main updates (December 17–18)

The December 17 source-audit measurements above remain valid for the exact historical commit and source bundle audited; they are not a fresh audit of the December 18 main head. Subsequent merged work includes:

- **Pregame evidence:** PR #23 adds target-specific context and immutable source/evidence archive references. PR #58 fixes cyclic study references in archive serialization. This improves reproducibility in code, but does not by itself prove a real scheduled production freeze or durable archive upload for an actual game.
- **Availability:** PRs #55–57 add reason-level diagnostics and official, current-season, pre-kickoff inactive-report checks. PR #59 adds a timestamped ESPN feed as a separate supplemental source. Do not conflate ESPN injury-list status with official NFL game-day active/inactive confirmation.
- **Role discovery:** PRs #24–25 surface emerging-player roles in snapshots. PR #61 adds last-three-versus-prior-three workload changes for targets, receptions, and carries, preserving known/appearance denominators. These are research leads only; no probability, candidate ranking, or availability change is claimed.
- **Historical/source audits:** PRs #27–54 extend participant filtering, depth-chart linkage and temporal diagnostics, market coverage audits, longest-rush/PBP reconciliation, and matched-denominator comparisons. PR #60 repairs season-long longest-reception evidence using the reconciled game-aligned PBP series. These fixes improve evidence completeness; they do not establish predictive lift or calibrated probability.
- **Active market scope:** PR #22 tightens position-by-position enforcement. The approved active set remains QB passing/rushing yards; RB/FB rushing/receiving yards and longest reception; WR/TE receiving yards, receptions, and longest reception. Other markets remain research-only.

No new post-merge source audit, current eligibility-count report, live sportsbook feed verification, calibrated probability validation, or real scheduled pregame freeze is asserted by the December 17 audit results above.

## Confirmed defects and operational gaps

### RESOLVED IN MAIN — Walk-forward completion logic counted empty score strings as completed

The December 17 pre-fix snapshot reported 272 completed games, while the independent source audit correctly reported 208 completed regular-season games. PR #17 added a shared finite-score check for both target-game completion and historical cutoff completeness, while preserving legitimate 0-0 finals. It added regression fixtures for empty strings, null/missing scores, valid zero scores, and blank-score historical games.

PR #17 was merged as `8e34dcbe9b21accc2b1f592f1a0c4907ca561fc4`. Both the regular test workflow [#49996629201](https://github.com/jcaivano93-afk/A/actions/runs/49996629201) and correctness workflow [#49996629470](https://github.com/jcaivano93-afk/A/actions/runs/49996629470) passed. The post-merge full refresh/build/upload [#49996738381](https://github.com/jcaivano93-afk/A/actions/runs/49996738381) and the subsequent active-scope build [#49997807377](https://github.com/jcaivano93-afk/A/actions/runs/49997807377) both completed successfully. Both live walk-forward outputs report 208 completed games out of 272 scheduled, 208 completed games without frozen predictions, zero cutoff-leakage violations, and zero post-kickoff prediction violations. This verifies the empty-score correction end to end. Both builds show no frozen historical predictions in the restored automation state; the coverage report does not imply any predictions were graded.

### P0 — Availability evidence coverage is insufficient; preserve the approved fail-closed rule

The earlier Week 15 snapshot diagnostic reported 2,588 roster/player-game entries, 56 eligible players, and 2,532 held for unknown status. The Weeks 1–14 replay log counted 33,995 roster rows, 29,485 unknown injury statuses, 995 out, 977 questionable and 30,462 research-review holds. These are historical counts from the pre-PR #55–59 pipeline and must not be presented as current post-merge eligibility totals.

The user explicitly approved this safety rule: initial recommendations focus on verified healthy/available players; questionable players remain out of recommendations until the near-kickoff recheck; out/doubtful players are excluded; weekly-roster `ACT` is **not** game-day active confirmation. A missing injury row must remain unknown unless another reliable pregame source resolves it. Do not weaken the gate by treating missing data or roster status as proof of health or active status.

The evidence pipeline has since been strengthened: PR #55 adds reason-level diagnostics; PR #56 checks official NFL game-day inactive reports; PR #57 requires current-season evidence published before the target kickoff; and PR #59 ingests the timestamped ESPN injury feed as supplemental evidence. ESPN is not authoritative game-day inactive confirmation and must not independently clear a player. The prior numerical counts have not been re-run here against the current main snapshot, so current eligibility totals remain unverified in this ledger. Preserve distinct states for unknown/source unavailable, verified available for initial research, questionable hold, out/doubtful exclusion, and confirmed game-day active/inactive. Weekly-roster `ACT` and an ESPN `active` injury status are not substitutes for official game-day inactive verification. If status cannot be verified, hold the player and allow a no-pick result.

### RESOLVED IN MAIN — Active candidate generation now enforces the approved prop scope

PR #18 merged as `8d5dc8c8355777d25a5b0da38a1ec9056dfd7700`. It retains the broad source-stat catalog for research but adds a separate active recommendation allowlist. Active candidates are limited to QB passing/rushing, RB/FB rushing/receiving, WR/TE receiving/receptions, and longest reception. Touchdown props, defensive player props, kicker props, targets as standalone picks, longest completion/pass and longest rush are blocked in `pickGame` and direct `buildCandidate` calls. PR #19 also applies the same filter to local and Vercel picks, props, games, and selected matchup recommendation views. Older frozen records and historical graded results are preserved unchanged; only recommendation presentation is filtered.

The regular test workflow [#49997715681](https://github.com/jcaivano93-afk/A/actions/runs/49997715681) and correctness workflow [#49997715744](https://github.com/jcaivano93-afk/A/actions/runs/49997715744) passed. PR #19's regular test workflow [#49998905309](https://github.com/jcaivano93-afk/A/actions/runs/49998905309) and correctness workflow [#49998905264](https://github.com/jcaivano93-afk/A/actions/runs/49998905264) also passed. The post-merge live refresh/build/upload [#49997807377](https://github.com/jcaivano93-afk/A/actions/runs/49997807377) also passed. It generated 15 current-week picks across 16 games and 15 matchup details, then uploaded the 1.33 MB compressed snapshot and durable state. The generator uses the active allowlist; the workflow log does not yet emit a per-market candidate histogram, so the allowlist is verified by code and regression tests rather than a separate runtime market-count report.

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
