# Gridiron Edge: Existing-Code Audit Against the Holistic Research Specification

> **Historical static audit:** This document records the 2026-12-16 source-code review and its then-current limitations. Runtime status has since changed: the merged main commit `b1d33780` passed a live 2026 source audit and full fetch/build/Blob upload on 2026-12-17. See [the current verified project status ledger](PROJECT_STATUS.md) for exact results and remaining gaps. The static findings about incomplete holistic matchup intelligence, uncalibrated probabilities and absent sportsbook integration remain relevant unless explicitly superseded.

**Repository inspected:** `jcaivano93-afk/A`  
**Branch:** `docs/holistic-research-spec`  
**Audit date:** 2026-12-16  
**Scope:** Read-only review of current source files. No production code, data pipeline, secrets, deployment or workflow was changed or run as part of this audit.

## Executive finding

The existing repository is a substantial starting point, not a duplicate project. It already has a free nflverse-oriented data pipeline, player histories, snap information, play-by-play, FTN charting, matchup snapshots, frozen picks and postgame grading. However, it does **not yet implement the full holistic research method**. Some current calculations are materially weaker than the agreed specification and must be corrected before trusting defensive matchup conclusions.

## What already exists

| Capability | Current implementation | Assessment |
|---|---|---|
| Free source pipeline | `fetch-data.js` downloads nine nflverse datasets; workflow restores/persists private Blob bundles | Present; end-to-end full-season fetch/build/upload is not verified |
| Player game history | `study.js` stores fullGames and recentGames with season/recent tendencies | Partial; verify game inclusion, zero vs missing and stat mappings |
| Snap/role context | `normalize.js`, `study.js` calculate snap share and role-change signals | Partial; route participation/target share are not fully represented |
| Play-by-play | `fetch-data.js` stores selected PBP fields; `matchup.js` inspects receiver targets | Partial; source fields are aggressively trimmed and no general contextual event model exists |
| Coverage/defender charting | FTN rows include coverage_scheme and defender_id; `matchup.js` attributes charted targets | Partial; only available charting, limited fields and no validated season-wide scheme split |
| Injury/depth context | injuries, weekly rosters and depth charts are downloaded; `gaps.js` reconciles some status | Partial; no confirmed official game-day inactive feed and no robust historical as-of injury timeline |
| Pregame freeze | `automation.js` freezes pick and matchup snapshot | Useful foundation; needs richer immutable evidence/source/model metadata |
| Postgame grading | `automation.js` grades completed picks and updates prop trust | Partial; grading is narrow and does not explain performance circumstances |
| Targeted web research | `gaps.js` logs searches and limits query budget | Partial; search provenance exists but source verification and research integration need strengthening |
| Weather | Schedule roof is surfaced in snapshot | Missing observed/pregame weather and field conditions |
| Market lines/prices | No verified sportsbook market feed documented | Missing; candidate thresholds must not be represented as live bets |

## High-priority correctness issues

### 1. Defensive aggregation is not game-level positional allowance

In `study.js`, `buildDefenseRanks()` loops over individual player-stat rows and pushes each player's stat into a team/position bucket. It then averages those individual rows. This is not the same as summing all opposing players' production for a given game and averaging the game totals.

Consequences:
- the denominator is player-stat rows, not defensive games;
- a defense's allowance can be distorted by how many players recorded rows;
- zero-production / absent-player handling is ambiguous;
- the resulting rank can misrepresent positional defensive strength.

**Required correction:** aggregate offense/player production by game, opponent defense, position and market first; then calculate per-game season and recent-game distributions from completed team games. Keep both game totals and player-level matchup evidence. Document eligibility and missing-data rules.

### 2. Recent defense window uses week numbers, not last completed games

The current `buildDefenseRanks()` selects recent rows with `week > cutoffWeek - 5`. This is a five-week window, not necessarily the defense's five most recent completed games. Byes, postponed games, incomplete weeks and missing data can invalidate it.

**Required correction:** derive each defense's chronological completed-game list strictly before the target kickoff/cutoff, then select the last five actual games. Exclude the upcoming matchup and preserve exact game IDs/dates.

### 3. Player stat normalization omits important fields

`normalize.js` currently maps passing/rushing/receiving yards and selected fields, but does not map core fields such as receptions, targets, passing completions/attempts, receiving longest and other required usage/efficiency fields into the normalized `stats` object.

**Required correction:** inspect actual downloaded source headers and map only fields confirmed to exist. Add schema tests. Do not guess column names or turn missing values into zero.

### 4. Longest reception is not implemented as a dedicated candidate market

The PBP selection in `fetch-data.js` includes receiver ID, complete_pass and yards_gained, which may support deriving longest receptions, but it currently lacks a dedicated, validated longest-reception aggregation and candidate path.

**Required correction:** derive per-player, per-game longest completed reception from validated pass plays; test against box scores; retain the exact appearance denominator. Add this market as distinct from receiving yards. Do not add longest completion or longest rush to the narrowed active prop card.

### 5. Pregame and postgame learning need stronger isolation

`automation.js` freezes a pick and matchup snapshot and grades completed picks, which is a valuable foundation. It also updates prop trust from graded outcomes. The current frozen record does not visibly guarantee a complete source manifest, exact feature cutoff, code/model version and all pregame context. The global trust update must be audited to ensure a later result cannot affect a prediction whose pregame snapshot is supposed to be evaluated as an earlier-time decision.

**Required correction:** make each pregame record immutable and self-describing; version data, features, model and weights; ensure postgame updates affect only future predictions and never rewrite prior records or contaminate chronological validation.

## Other gaps against the specification

- **Game circumstances:** no integrated observed weather, pregame forecast history, field conditions or structured game-context explanations.
- **Historical availability:** injury reconciliation is a current-week lookup, not a full historical as-of timeline; official inactives are not confirmed.
- **Player archetypes:** no structured RB running-style or WR/TE route/skill archetype model.
- **Individual defender evaluation:** FTN target-level defender attribution exists in a limited matchup view, but no reliable season-long defender matchup history, coverage target denominator or robust personnel context.
- **Scheme splits:** limited FTN coverage labels are surfaced for a selected player's game; no validated historical player-vs-man/zone sample engine.
- **Offensive opportunity:** snap share exists; route participation, target share, air yards, YAC, yards after contact, missed tackles and blocking/context features are not comprehensively integrated.
- **Defensive game logs:** current defense rank is not a reliable per-game positional allowance distribution.
- **Game-level causal context:** PBP and recaps are not systematically joined to injuries/weather/personnel and marked as verified facts versus hypotheses.
- **Market data:** no confirmed sportsbook line/price feed; do not describe model-derived thresholds as live book lines.
- **Research search:** query logging and budget controls exist, but search acceptance and source validation need review before relying on it as an evidence ledger.
- **Testing:** `smoke.js` is mainly file/module/API availability checks; no focused tests currently establish correct positional game aggregation, chronological five-game selection, source mappings, longest reception or no-lookahead behavior.

## Recommended implementation sequence

### Phase 0 — Protect the baseline
1. Keep this specification and audit in version control.
2. Capture the current main-branch commit and verify the existing workflow/data state before code changes.
3. Add focused fixtures/tests before changing calculations.

### Phase 1 — Correctness and data contracts (first coding milestone)
1. Inspect actual source CSV headers and representative rows.
2. Build schema validation and explicit normalized stat mappings.
3. Correct defensive aggregation to per-game opponent positional totals.
4. Select each defense's last five completed games by game chronology.
5. Define played/active/inactive/zero/missing semantics and exact denominators.
6. Add tests for byes, missing weeks, multi-player position groups, zero stats and future-game exclusion.

### Phase 2 — Core player markets and game histories
1. Add receptions, targets, completions, attempts and other confirmed source fields.
2. Derive longest reception from PBP and validate against official box scores.
3. Store reusable player/team game-level records and exact five-appearance samples.
4. Add usage distributions and market-specific hit rates without assuming every absent row is zero.

### Phase 3 — Circumstances and personnel
1. Integrate pregame weather snapshots and observed game weather as separate facts.
2. Preserve historical injury designations, official inactives and in-game injuries with timestamps.
3. Join lineups/depth charts and defensive personnel to game records.
4. Add structured context tags with source and confidence.

### Phase 4 — Player traits, defense and scheme
1. Build defensive player/archetype matchup histories from verified game-level evidence.
2. Expand FTN/charting analysis only where coverage and defender assignment are actually available.
3. Build player-vs-coverage splits with sample sizes and source coverage.
4. Add RB/WR/TE traits as sourced or explicitly inferred features, never as unsupported labels.

### Phase 5 — Prediction and learning integrity
1. Freeze complete pregame evidence, source manifests, cutoffs and model version.
2. Separate postgame facts and diagnosis from pregame features.
3. Add chronological/out-of-sample validation and calibration reports.
4. Audit prop trust updates and ensure no hindsight leakage.
5. Add sportsbook markets only when an identifiable, reliable source is available.

## Explicit non-goals for the first coding milestone

- Do not rebuild the application or create another repository.
- Do not replace the free source pipeline without evidence it is unusable.
- Do not add paid APIs.
- Do not claim live sportsbook lines, official inactives, weather history, routes or coverage splits when the source does not provide them.
- Do not tune prediction weights against the same games used to report model performance.
- Do not alter historical frozen picks to improve their appearance.

## Audit status

This is a source-code review, not a successful end-to-end data validation. No actual 2026 source bundle was loaded and no workflow was run in this audit. The highest-value next action is Phase 1: validate source schemas and repair defensive game-level aggregation with tests before building more sophisticated matchup features.
