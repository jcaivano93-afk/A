# Injury context study v1 — December 20, 2026

## Reproducibility

- Study branch: research/injury-context-study-v1
- Study code commit: 22fa67a9abc0f1e17b6a9e68331fffcaebfe2988
- Workflow run: https://github.com/jcaivano93-afk/A/actions/runs/50587037575 (success).
- Study artifact: 17349927210; ZIP SHA-256 ec82072ffaa0e4a407c1e102965a91f7339d8119efcb864febef2ede3b49150e (downloaded digest matched).
- Input: v2 workflow 50585822440, 209 sealed ledgers, 3,169 original candidates, 776 distinct player-games. Not 209 games with viable candidates. Saturday games were not included in the frozen replay.
- Restored injuries snapshot: 4,864 weekly records, fetched 2026-12-20T03:00:09.346Z. Zero explicit row timestamps, zero daily practice dates. All 776 candidate player-games held in strict injury mode.
- Weekly exploratory labels: full 618, limited 102, did-not-practice 56. This is an injury-report-selected cohort, not a healthy-versus-injured comparison.

## Independent feature results (exploratory)

Rates below are observed under outcomes against the original research reference thresholds, excluding pushes and missing actuals, not sportsbook lines or calibrated forward probabilities.

| Position / market / factor | Under outcomes | Graded nonpush |
|---|---:|---:|
| RB rushing yards, full practice | 56 | 95 |
| RB rushing yards, limited practice | 11 | 16 |
| RB rushing yards, did not practice | 0 | 1 |
| WR receiving yards, full practice | 69 | 112 |
| WR receiving yards, limited practice | 14 | 26 |
| WR receiving yards, did not practice | 3 | 9 |
| RB rushing yards, prior out report | 8 | 8 |
| RB rushing yards, other prior report | 38 | 69 |
| RB rushing yards, unknown prior report | 21 | 35 |
| RB rushing yards, recent recorded carry share down >=15 percentage points | 18 | 25 |
| RB rushing yards, carry share within 15 percentage points | 34 | 64 |
| RB rushing yards, carry share up >=15 percentage points | 14 | 22 |

Prior-out RB sample: 2/2 nonpush outcomes under in weeks 1–10 (1 missing), 6/6 in weeks 11–14. Original sides were all over. This feature emerged after reviewing outcomes; no validation or causal claim. Six observations with matched workload: mean change -2.33 carries compared with sealed recent median. Dated official team reports below separately corroborate previous out/inactive designations; target outcomes still derive from sealed replay and have not all been independently reconciled against ESPN.

| Week | Player | Ref | Actual | Original side | Weekly practice label (undated) | Previous out corroboration |
|---|---|---:|---:|---|---|---|
| 7 | AJ Dillon | 9 | missing | over | Full | https://www.panthers.com/news/week-6-inactives-at-philadelphia-monroe-freeling-out-this-week |
| 8 | Jeremiyah Love | 41 | 23 | over | Full | https://www.azcardinals.com/news/injury-report-week-7-vs-broncos |
| 10 | Bam Knight | 24 | 19 | over | Full | https://www.azcardinals.com/news/injury-report-week-9-vs-seahawks-x2054 |
| 11 | CJ Donaldson | 15.5 | 5 | over | Full | https://www.neworleanssaints.com/news/injury-report-carolina-panthers-vs-new-orleans-saints-2026-nfl-week-10-friday |
| 12 | Woody Marks | 62 | 13 | over | Full | https://www.houstontexans.com/news/week-11-injury-report-texans-vs-colts |
| 13 | Kenneth Walker III | 102 | 60 | over | Full | https://www.chiefs.com/news/week-12-inactive-players-chiefs-vs-bills |
| 13 | Roschon Johnson | 13 | 0 | over | Full | https://www.chicagobears.com/news/three-bears-players-ruled-out-of-thanksgiving-game-in-detroit-injury-update |
| 13 | Keaton Mitchell | 6 | 3 | over | Full | https://www.chargers.com/news/patriots-justin-herbert-inactives-week-12-2026 |
| 14 | Cam Skattebo | 68.5 | 45 | over | Limited | https://www.giants.com/news/inactives-week-13-san-francisco-49ers-malik-nabers-abdul-carter-francis-mauigoa-cam-skattebo-nfl |

Roschon zero is a sealed grade, not independently verified offensive participation; audit before interpreting. Even excluding that case, seven remaining sealed nonpush observations fall under. Do not infer 100% probability.

## Saturday development example (outside replay)

Swift: W14 limited all week and inactive; W15 Tuesday estimated full walkthrough, Wednesday and Thursday full; no final injury designation. Sources: https://www.chicagobears.com/news/injury-update-kyler-gordon-set-to-return-vs-dolphins ; https://www.aol.com/articles/bears-final-injury-report-game-192919000.html ; https://chicago.suntimes.com/bears/2026/12/16/bears-practice-report-rb-dandre-swift-to-play-sunday . Buffalo team preview https://www.buffalobills.com/news/bills-vs-bears-breakdown-what-advanced-stats-say-about-the-primetime-week-15-matchup lists hip instead of knee; preserve source discrepancy, do not infer clinical severity. NFL pregame capsule lists BUF rush defense 99.4 yards/game, eighth: https://media.nfl.com/content/dam/communications/football-communications/2026/capsules/Week%2015%20Capsules.pdf . User-supplied screenshots: Swift 25/47.5, Monangai 42/39.5, nine carries each. This is postgame interpretation, not a new frozen prediction.

## Decision

No production changes, no new weights, no confidence estimates. Prior absence is a candidate research factor; retain full daily practice sequence, limitations, severity if explicitly documented, return status, teammate share, line and front context. Reconstruct dated primary-source reports, cross-check actuals and identities independently, include comparable non-injury-report player-games, pre-register a test and evaluate on an unseen chronological sample. Keep PR #72 draft/unmerged and existing v2 record intact.
