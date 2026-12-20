# Comparative prop ranking experiment v1 (research only)

Frozen method specification, fixed before running the comparative replay. This
does not merge PR 72, modify production ranking/side rules, deploy, publish
predictions or overwrite frozen picks.

## Evaluation population

2026 regular season weeks 1–14 plus the completed SF–LAC (Dec 17), SEA–PHI
and CHI–BUF (Dec 19) week 15 games if present in the restored source bundle.
Report missing games and candidate counts. Retain the current candidate,
market, availability and four-usable-appearance gates. All methods receive
the same experimental candidate pool, threshold and recommended side. The
experimental betting-universe input maps are restricted to the existing target
study's eligible game IDs; this also restricts prior QB attempts that can
otherwise fall outside the target study. Existing report calls remain unchanged.

## Ranking rules

* Baseline: existing candidate ranking comparator and tie order.
* Trend: signed normalized difference between the last three and preceding two
  market values, only with five known observations.
* Opponent: one same-position comparable per last five eligible opponent
  games, matched by closest prior game workload within 35% or one opportunity
  of the target player's five-appearance median. Select before reading the
  comparable's market result. Compare the same threshold and side. At least
  three decisive distinct games; no fill for unavailable comparable or value.
* Workload: signed normalized change in attempts/carries/targets (as relevant),
  five known observations; snap-share and role-change context is retained, not
  an independent score. No fabricated zero.
* Margin: signed historical median minus threshold, normalized by max of
  absolute median deviation, ten percent of threshold, and one.
* Combined: equal weights on those four signals.
* Each adjustment is 0.25 times its bounded signal, added to the baseline
  percentile rank. Combined divides by four; missing signals make no
  adjustment, remain null, and are reported as missing. Tie goes to baseline.
* Random benchmark: 20 fixed SHA-256 permutations of the same eligible pool
  (not used to choose or tune the winning method).

For each game keep up to ten, including all candidates if fewer. Persist the
complete selection and evidence before reading target results, with SHA-256
verification. Grade separately, verify ranked baseline agrees, count missing
and pushes separately. Report top 1/3/5/10, game-paired hit differences when
the decisive counts match, feature coverage and random seed range. Review
misses and evidence without adjusting the locked ledger. Results are
correlated within games, not calibrated chances, and not validated betting
returns. Weeks 11–14 use the existing history cap at week 10. Week 15 is
development; some outcomes were seen before designing the method. All are
retrospective reconstructions, not genuine before-kickoff source snapshots.
Future untouched games are required for independent validation.

The active scope is currently QB passing/rushing yards, RB rush/receive
yards and longest reception, WR/TE receiving yards/receptions/longest
reception. Broader research markets have to be enabled and source-validated
in a separate experiment; no claims are made for them here.

## Run

Branch-scoped GitHub Actions workflow, read-only restore and independent
artifact. Locally: restore verified historical data, run the existing suite,
then `node --test test-comparative-prop-ranking.js` and
`node comparative-prop-replay.js` in a fresh workspace. Output
`comparative-replay/` contains sealed per-game evidence and selections,
separate grades and report JSON. The runner refuses an existing ledger
directory rather than overwriting it.
