# Gridiron Edge — Data Pipeline Audit

> **Historical audit note:** This document preserves the static review and its findings. Its runtime-status statements are superseded by [the current verified project status ledger](PROJECT_STATUS.md). The merged main commit `b1d33780` passed live source audit run [#49984734127](https://github.com/jcaivano93-afk/A/actions/runs/49984734127) and full refresh/build/upload run [#49984734301](https://github.com/jcaivano93-afk/A/actions/runs/49984734301) on 2026-12-17.

**Reviewed:** 2026-12-17  
**Branch:** `feature/phase1-data-integrity`  
**Scope:** Static review of ingestion, normalization, identity joins, player/game history, defensive aggregates, snapshot generation and the available source-audit workflow.  
**Historical runtime limitation at the time of the static review:** The live source audit had not yet run when this review was written. A later main-branch audit fetched all nine 2026 datasets and passed the source and cutoff checks; see the status ledger for measured results.

## Executive decision

**Keep the existing nflverse-based pipeline, but do not trust its player opportunity and historical samples until the identity, season-type and missing-value defects below are repaired.** A full rewrite is not justified. The current pipeline has useful foundations: canonical GSIS player IDs in player stats/rosters, game schedules, PBP, injuries, depth charts, FTN charting and an existing manifest/snapshot process.

## Confirmed high-severity findings

### P0 — Snap counts are not joined to canonical player IDs

The nflverse snap-count schema uses `pfr_player_id`, while player stats use canonical GSIS IDs. The branch now builds a unique PFR-to-GSIS map from the already-downloaded players dataset (`pfr_id -> gsis_id`), crosswalks unambiguous rows, preserves direct GSIS IDs, and marks unmatched, ambiguous, and conflicting identities without joining them. The official [players loader](https://nflreadr.nflverse.com/reference/load_players.html) defines GSIS as the primary key and includes PFR IDs; the [snap-count dictionary](https://nflreadr.nflverse.com/articles/dictionary_snap_counts.html) documents `pfr_player_id`.

Consequences:
- snap rows cannot reliably join to player histories by GSIS ID;
- snap share, recent role, and role-change evidence can be absent;
- snap-only appearances are not added by `buildPlayerTendencies()`;
- player audit checks may treat a lack of matched snaps as lack of evidence rather than a failed join.

**Decision / branch implementation:** The PFR-to-GSIS crosswalk is implemented using the existing players file. Conflicting or ambiguous IDs are withheld from joins; unmatched IDs remain unlinked. Ingestion now requires the PFR and GSIS columns, the server exposes total/matched/unmatched counts and per-status counts, and the live audit reports the match rate. Never join by player name alone. Actual live match rate is still unmeasured until the live audit runs.

### P0 — Regular-season and postseason rows are mixed in player/roster/snap history

The source datasets expose `season_type` or `game_type` values for REG and POST. `fetch-data.js` filters PBP to REG, but does not apply the same filter to player stats, snap counts, weekly rosters or depth charts. `buildPlayerTendencies()` filters by week only, and roster/snap grouping also does not consistently filter game type.

Consequences:
- postseason week numbers can overlap regular-season week numbers;
- player histories, last-five samples, role data and weekly rosters can include the wrong game type;
- PBP and player stats can describe different game populations.

**Decision:** Repair at ingestion/normalization. Keep REG and POST available as explicitly separate datasets/fields, but make every research query declare its season type. The active regular-season research path must use REG only. Add tests where REG and POST have the same week number.

### P0 — Missing source fields are silently converted to zero

`normalizeStats()` uses zero fallbacks for derived values including touchdowns, defensive interceptions, fumble recoveries/lost, combined tackles, return yards/attempts and combined yards. `normalizeSnaps()` defaults missing snap share to zero. Some combined metrics use `|| 0` for their components.

Consequences:
- unknown becomes indistinguishable from verified zero;
- incomplete source coverage can create false hit-rate observations and role signals;
- combined metrics can be understated if one component is absent.

**Decision / branch implementation:** The feature branch now removes the zero defaults in `normalizeStats()` and `normalizeSnaps()`. Derived totals are created only when every required component is present. Explicit zero values are retained. Missing source fields remain absent/unknown. Regression coverage was added in `test-normalize-integrity.js`.

The repair also extends downstream: snap-only appearances retain an empty stats object; defensive sack totals require every recorded player row at that position to have a known sack value; snap-share averages exclude missing values and use offense, defense, or special-teams percentages according to position; longest catch/rush/pass values are only admitted when play counts reconcile with the player's box-score counts; and pick/matchup/player-audit calculations exclude null values instead of allowing JavaScript's `Number(null) === 0` coercion.

The official player-stats documentation says the feed aims to match official NFL box scores, but it does not define an absent player-game row or absent field as a verified zero. Therefore this implementation does not infer zero from absence. See the [player-stats loader documentation](https://nflreadr.nflverse.com/reference/load_player_stats.html) and [player-stats dictionary](https://nflreadr.nflverse.com/articles/dictionary_player_stats.html).

A reworded source-schema search also confirmed that the nflverse player-stats dictionary does **not** list `fumbles_lost_total`; it lists the component fields `sack_fumbles_lost`, `rushing_fumbles_lost`, and `receiving_fumbles_lost`. The branch removes the unsupported aggregate-field mapping and derives the total only when all three documented components are present. The dictionary separately documents `def_tackles_solo` and `def_tackle_assists`, which are the two components used for combined tackles.

### P0 — Pregame cutoffs are week-based, not game-time-based

Study and defensive calculations use `cutoffWeek`; the server sets it using special hard-coded week rules. This does not express the required information cutoff for an individual matchup kickoff. The depth-chart normalizer uses the earliest upcoming kickoff across the entire scoreboard as one global timestamp for every game.

Consequences:
- a historical reconstruction can include later same-week games;
- two games in the same week cannot have distinct pregame data cutoffs;
- later kickoff games may miss valid depth-chart updates published after the first game begins.

**Decision:** Replace the single week cutoff with an explicit `asOf` timestamp / target game cutoff for pregame analysis. Filter completed games by actual kickoff/completion time before the target kickoff. Resolve time-stamped depth-chart records separately for each target game. Keep week as a descriptive field, not the temporal boundary.

### P1 — Defensive allowance aggregation was unsafe for missing positional data

The initial defensive aggregation treated absent position/stat rows as zero. The current branch correction preserves missing position/stat observations as unknown and has a regression test.

**Decision:** Keep the correction, but extend tests for partially missing stat values, team-game incompleteness, byes, postponements, multiple players at a position, and same-week future-game exclusion. A passing fixture is not a full source validation.

## Additional confirmed risks

### P1 — Source manifest can describe a mixed/stale dataset bundle

`fetch-data.js` retains prior source entries when only selected datasets are fetched, but writes a new top-level season and sets `ok` based only on failures in the current request. The manifest does not store a per-source season, schema version/hash, source last-updated value or content hash. Files are written directly to final paths rather than atomically.

**Risk:** a partial refresh can leave files from different seasons or retrieval times while the manifest appears successful.

**Decision:** Repair. Store per-source season, schema fingerprint/version, fetched time, source last-modified/release time where available, row count, file hash and validation status. Mark the bundle usable only when all required sources are present and compatible. Write to temporary files and atomically replace after validation.

### P1 — Source schema validation is too shallow

`validateSchema()` checks only column names from the first parsed row and has no per-dataset distinction between required and optional columns, no value-domain checks, no duplicate-key checks and no minimum coverage checks. `relax_column_count: true` can mask malformed CSV records.

**Decision:** Repair. Use explicit schema contracts per dataset and version, validate key fields/types/domains/duplicates/coverage, and fail loudly on malformed rows. Optional fields must remain optional and produce a visible capability gap rather than a fabricated value.

### P1 — Player appearance semantics need a canonical definition

`buildPlayerTendencies()` combines player-stat rows with snap-only appearances. This is a useful design, but the pipeline needs to define:
- actual appearance (offensive participation vs any participation);
- market-specific opportunity (e.g. pass attempt, target, carry);
- active but zero production;
- inactive/no appearance;
- source missing/unavailable.

A player taking one offensive snap is not equivalent to having a meaningful opportunity in every market. A snap-only zero can be valid for a receiving result only if PBP/box-score coverage is confirmed for that game.

**Decision / branch implementation:** Snap-only rows are now retained as appearances with `stats: {}` and `appearanceSource: 'snaps_only_stats_unknown'`; they no longer generate zeroes for every position-appropriate market. Player tendencies preserve a five-appearance array with `null` in unknown positions and report known observation count separately from appearance count. Role-change evidence is withheld when the latest three snap-share observations are incomplete. The crosswalk now resolves unambiguous PFR IDs before these appearances are joined to canonical player histories. Its actual feed match rate remains pending the live source audit.

### P1 — Longest-reception zeros depend on PBP completeness

`buildLongestReceptionTendencies()` assigns zero when no completed catch was found in PBP. That is valid only if the PBP source for that game is complete and the player's appearance is confirmed. The current audit's expected-log comparison also uses zero when the PBP map has no record, so it can fail to distinguish no catch from missing PBP.

**Decision / branch implementation:** Longest reception now requires the PBP completed-catch count to match the player's official reception count for that game. Longest rush and QB longest completion use the same reconciliation against carries and completions. A mismatch or missing player-stat count remains unknown; an explicit zero-attempt/reception game remains zero. The last-five array retains unknown games as `null`, rather than backfilling with older known games. This is a conservative per-player reconciliation, not a global PBP completeness certificate.

### P1 — PBP compaction discards useful football context

The current PBP whitelist keeps a narrow set of fields. It omits many documented fields needed for holistic game context, such as down, distance, quarter/time, score, drive, shotgun/no-huddle, QB dropback/scramble, pressure/sack context, penalties and play description. The exact field list should be chosen from the official data dictionary and feature requirements, not guessed.

**Decision:** Expand selectively after a data contract is written. Keep raw PBP or a reproducible compressed raw copy; normalize the needed fields into reusable play-level facts. Do not discard source columns before we know they are unnecessary.

### P2 — Injury feed is not a final inactive feed

The nflverse injury dataset contains injury report/practice designations and timestamps; it is not a substitute for final official game-day inactive confirmation. The project must not infer that no injury row means a player is healthy or cleared.

**Decision:** Keep it as an injury-report source with timestamp and provenance. Add a separate official inactive source/check at game time. Missing status remains unresolved, not healthy.

### P2 — Data refresh timing matters

nflverse documents that PBP/player stats update after game windows and that stat corrections may arrive later in the week; it recommends a later refresh after corrections. Its docs also state that FTN participation from 2023 onward is only available after postseason completion and does not update during the season. Do not assume every data family is live or equally fresh.

**Decision:** Record each source's actual freshness and availability. Do not use postseason-complete participation as a live weekly input. PFR snap counts can now join through the players crosswalk; validate the live match rate and season/game coverage before relying on the resulting opportunity history.

## Source-contract references

- nflverse player stats dictionary: https://nflreadr.nflverse.com/articles/dictionary_player_stats.html
- nflverse snap-count dictionary: https://nflreadr.nflverse.com/articles/dictionary_snap_counts.html
- nflverse PBP dictionary: https://nflreadr.nflverse.com/articles/dictionary_pbp.html
- nflverse players dictionary / canonical identifiers: https://nflreadr.nflverse.com/articles/dictionary_players.html
- nflverse weekly roster dictionary: https://nflreadr.nflverse.com/articles/dictionary_rosters.html
- nflverse depth-chart dictionary and 2025+ timestamp change: https://nflreadr.nflverse.com/articles/dictionary_depth_charts.html
- nflverse injury dictionary: https://nflreadr.nflverse.com/articles/dictionary_injuries.html
- nflverse data update/availability schedule: https://nflreadr.nflverse.com/articles/nflverse_data_schedule.html

## Implementation order

1. **Identity joins:** [crosswalk implemented] PFR snap ID -> GSIS via players table; run the live audit and quantify match coverage.
2. **Season-type isolation:** REG/POST explicit filters across player stats, snaps, rosters, PBP and schedule.
3. **Missing-vs-zero semantics:** [partially implemented on this branch] remove silent zero defaults and add market-specific observation status.
4. **Game-time cutoff:** per-target-game as-of timestamps; chronological completed-game windows.
5. **Source manifest/schema contracts:** atomic writes, per-source version/freshness/hash, bundle-level validity.
6. **PBP coverage and longest reception:** verified covered games, separate missing/no-catch outcomes.
7. **Expand football context fields:** only after field-level source contracts and tests exist.

## What has not been established

- The static review itself did not run a fresh source download; a subsequent 2026 fetch and audit did run successfully on main. Exact measured counts and coverage are recorded in `docs/PROJECT_STATUS.md`.
- The subsequent live audit measured a 100% PFR-to-GSIS snap identity match rate for the audited source vintage, zero target-game cutoff violations, zero incomplete last-five defensive samples and zero unresolved receiving-yard mismatches.
- The source-audit workflow supports manual dispatch and a push trigger for audited ingestion changes; run #49984734127 succeeded.
- No claim is made that current player props, probabilities or recommendations are accurate.

## Recommendation

**Do not rewrite the entire app. Do not add more prediction features yet.** Keep nflverse and the current application shell. Repair the data contracts and joins first, then run the full source audit and publish a measurable coverage report. Replace only a component that fails its tests or cannot support the required temporal/identity semantics.

## Test-suite status observed during this audit

**Validation completed on feature commit `1825f47eddb0d4269a477b0f3753b3cc7cfefec9`:**
- `npm run test:all`: passed, including pick-engine, defensive-allowance, normalization, player-study, matchup, and player-audit integrity regressions.
- `npm test`: **51 tests passed, 0 failed**.
- GitHub Actions correctness workflow: passed.
- GitHub Actions full regression workflow: passed.
- Crosswalk regression coverage verifies unique PFR-to-GSIS mapping, unmatched IDs, ambiguous IDs, direct-ID conflicts, `loadAll()` integration, and snap-only appearance joins.

The full-suite test expectations were updated where they encoded the old unsafe behavior (for example, treating snap-only appearances as verified zero production) or conflicted with the approved prop scope (defensive recommendations are sacks-only). The market catalog now includes the supported TD and target markets and kicker field-goal/extra-point markets, while unsupported punting markets are excluded.

The one-time live 2026 source audit was skipped during this static review. It subsequently ran successfully on main commit `b1d33780`; see [run #49984734127](https://github.com/jcaivano93-afk/A/actions/runs/49984734127) and the status ledger for actual match rate, source row counts, cutoff results and coverage. Fixture tests still do **not** establish prediction accuracy or calibrated probabilities.
1. `test/all-prop-markets.test.js`: expects a broad catalog including punting, tackles, TDs and defensive interceptions; current catalog does not contain all those markets.
2. `test/defense-aggregation.test.js`: defensive sack-allowance assertion fails because the expected `ranks.LB.sacks.AAA` result is undefined.
3. `test/prop-scope.test.js`: expects a broad candidate catalog including TDs, tackles, defensive interceptions, kicking/punting and longest-play markets; current catalog does not match those expectations.

These failures expose a test/specification mismatch and a defensive-allowance defect that the focused tests did not cover. The two market-catalog failures also show that the active prop scope is not consistently represented in code and tests. They must be resolved deliberately against the user's latest scope before changing the catalog. The current branch run is the observed failure; a separate clean run on the unmodified main branch was not performed, so this audit does not label these as proven regressions introduced by the current branch.


## Live 2026 follow-up: EPA opportunity coverage and multi-lateral receiving yards

The live audit initially flagged 81 incomplete position/metric rows, all involving EPA fields. These are not ordinary box-score measures: nflfastR derives them from play-by-play event groups. Its current implementation calculates:
- `passing_epa` from `pass` and `qb_spike` plays, grouped by `passer_player_id`;
- `rushing_epa` from `run` and `qb_kneel` plays, grouped by `rusher_player_id`;
- `receiving_epa` from plays with a non-null `receiver_player_id`.

The defensive aggregation now uses the corresponding PBP event as an opportunity check. A missing EPA value becomes zero only when the game has PBP coverage and no qualifying event for that position. If a qualifying event exists but one of its players lacks the EPA value, the position/game remains unknown. Unmapped event identities and games without PBP are also kept unknown. This prevents both false missing-data warnings for positions with no opportunities and false zeroes when evidence is incomplete.

The audit's `epaOpportunityAudit` reports status counts and examples, including `verified_zero_opportunity`, `missing_source_stat_for_opportunity`, `unmapped_opportunity_player`, and `missing_pbp_game`.

### Receiving-yard reconciliation: multi-lateral PBP limitation

The four receiving-yard mismatches from the first live audit were checked against the official NFL gamebooks for:
- 2026 Week 10 San Francisco–Dallas: the final play includes several laterals; Cooper Beebe is credited with -6 lateral yards.
- 2026 Week 12 Chicago–Detroit: the final play includes several laterals; Jameson Williams receives +9, Jahmyr Gibbs receives -6 and then +11 (net +5), and Jared Goff receives +3.

The nflfastR PBP dictionary explicitly says `lateral_receiver_player_id` identifies only the **last** player to receive a lateral when multiple laterals occur in one play. Therefore the ordinary PBP fields cannot reconcile every player's receiving-yard total on those plays. The official gamebook reconciles the four differences exactly. The verified player/game adjustments and official gamebook URLs are stored in `data/verified-multiple-lateral-reconciliations-2026.json`; the live audit keeps the raw mismatch count visible while separating verified multi-lateral cases from unexplained discrepancies.

This exception file is evidence-backed, not a blanket waiver: any future mismatch without a matching verified player/game adjustment remains unresolved. Longest-reception calculations continue to use completed catches, not lateral yards, so lateral movement is not misrepresented as a catch length.
