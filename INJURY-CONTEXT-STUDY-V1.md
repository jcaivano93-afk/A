# Injury context study v1

Research branch only. No production ranking, calibration, deployment, or availability gate changes.

## Fixed input and evidence

Read the original v2 replay artifact (workflow 50585822440), verify every pregame and grade digest, and compare the original candidates at their original reference thresholds. Restore the historical source snapshot read-only. The source snapshot may differ from the original run, so preserve the source manifest and do not rewrite frozen records or outcomes. Saturday games are not included in the sealed replay.

Injury evidence is linked by exact 2026 season, team, week and player ID, not name. Analyze explicitly timestamped reports before kickoff separately from undated week-only observations. Explicitly malformed or post-kickoff timestamps are excluded. Conflicting reports are held. Missing injury records cannot establish health. Weekly reports do not establish daily practice progression. Body area and practice participation are proxies, not clinical severity grades. A prior out designation is not proof that the player missed an actual game.

## Individual feature comparisons

Compare full, limited and did-not-participate practice labels; injury body areas; dated practice progression; prior out reports and consecutive out reports; and recent RB/FB carry share versus the median of preceding eligible appearances. Backfield share requires known carries for at least two unique linked backfield players. This is recorded backfield carry share, not a depth chart assignment. The 15-percentage-point share-change bin is exploratory, not a penalty or tuned rule.

Each feature is assessed separately, stratified by position, prop, and original side, tracking hits, misses, pushes, unresolved outcomes, and observed under/over totals. Report distinct player-games and games alongside candidate counts. Compare realized opportunity with the sealed median when refreshed target data reconcile with sealed actuals. Prior-week injury reports may be used only before the target kickoff; opportunity history is restricted to sealed eligible game IDs. Separate weeks 1–10, 11–14, and the already-observed Thursday game in week 15. These are associations on a selected research candidate pool, with correlated events, not calibrated probabilities or a prospective holdout.

Do not select an injury adjustment based on these observations. First obtain timestamped practice and game availability archives, verify completeness, then pre-register a comparison against the unchanged engine and assess future unseen games. No actual sportsbook odds were reconstructed.

## Execute

`node --test test-injury-context-study.js`

`node injury-context-study.js v2-input`

Preserve generated report and separate strict/weekly observation files as workflow artifacts.
