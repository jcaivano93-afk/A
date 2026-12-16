# Gridiron Edge: Holistic Research and Learning Specification

**Status:** Approved product/research direction  
**Scope:** NFL player-prop research, matchup evaluation, pregame prediction, postgame audit and continuous improvement  
**Operating principle:** Understand the game, not just the numbers.

## 1. Mission

Gridiron Edge must evaluate players, offenses and defenses using historical production **and the circumstances that produced it**. It must distinguish repeatable skill and opportunity from opponent effects, personnel, scheme, injuries, weather, game conditions and ordinary variance.

The system's job is not to explain yesterday with hindsight. It is to identify, using only evidence available before kickoff, which factors genuinely improve our understanding of the next matchup. Every prediction must be frozen before the game. Completed games are analyzed separately to improve future methods without rewriting the past.

## 2. Evidence hierarchy and provenance

Every material claim must retain:
- source/provider and source URL or dataset/file;
- retrieval/publication timestamp;
- game, season, week and player/team identifiers;
- whether the information was available before kickoff;
- sample size, denominator and calculation method;
- verification status and known limitations.

Use this evidence-status vocabulary:
1. **Verified raw data** — directly calculated from a validated source.
2. **Corroborated** — supported by multiple independent reliable sources.
3. **Single-source** — supported by one identifiable source.
4. **Inferred** — a reasoned interpretation, not directly measured.
5. **Unknown / insufficient evidence** — unavailable or inadequate.

Never silently convert an inference into a fact. Never invent missing values. Distinguish zero production from missing data, a player who did not play, and a player who was active but had no recorded opportunity.

## 3. Game-by-game context record

Every historical game is an independent evidence unit. For each team and relevant player, capture or research what is available:

### Game environment
- date, kickoff, venue, home/away, surface and roof;
- observed weather at the stadium: precipitation type/intensity, wind, temperature and field conditions;
- pregame forecast separately from observed conditions;
- score progression, possession/opportunity context, pace and overtime;
- unusual events that materially changed the game.

### Player and team availability
- official injury designations and game-day inactives;
- known in-game injuries, exits, returns and limitations;
- offensive-line, skill-position and defensive personnel availability;
- replacements, depth-chart changes and role changes;
- source timestamp, because later-discovered information must not be backdated into a pregame record.

### Opportunity and execution
- snaps and snap share, carries, targets, receptions, routes/route participation when available;
- target share, air yards, depth of target, yards after catch, yards after contact, missed tackles forced and explosive plays where sourced;
- passing attempts/completions, pressure, sacks and scramble/rush production;
- blocking, alignment, personnel group and play design when evidence exists.

Do not claim a circumstance caused a result merely because it coincided with it. Record the observation, assess plausible influence, and label causal explanations as hypotheses unless directly supported.

## 4. Player and team history

Maintain two complementary views:
- **Full season:** all eligible games available as of the prediction cutoff.
- **Recent form:** last five player appearances for player analysis; last five completed team games before kickoff for opponent analysis.

Also retain each individual game record and relevant context. The last five are a lens, not a substitute for season history or game-level evidence.

For each market, calculate game-by-game values, mean, median, high, low, hit counts at explicit thresholds, sample denominator, consistency/variance and relevant usage. Longest reception is its own market and must be derived and validated independently; it is not a proxy for receiving yards. Missing appearances, byes, inactive games and zero-stat games must be handled explicitly.

## 5. Defensive evaluation

Do not label a defense simply good or bad based on one aggregate ranking.

Evaluate:
- positional allowances (RB rushing/receiving/receptions; WR receiving/receptions; TE receiving/receptions; QB passing/rushing/pressure);
- game-by-game opponent production, then per-game totals and rates;
- full-season profile versus the five most recent completed games;
- opponent quality and offensive/player context;
- explosive plays, efficiency, volume and consistency;
- player archetypes and individual defenders.

For RBs, distinguish downhill/power, elusive/make-miss, lateral/cutback, outside-speed, gap/inside and receiving roles. For WRs/TEs, assess alignment, route type, release, separation, speed, size, contested catches and after-catch ability. Evaluate defensive line, linebackers, corners, slot defenders and safeties, including replacements and injuries.

A position-level average can conceal a player-specific vulnerability. Identify which players and player styles have succeeded or struggled against the defense, and whether the evidence is repeatable or driven by a small sample or unusual circumstance.

## 6. Scheme and player-fit evaluation

Where reliable charting or play-level data exists, compare player performance against:
- man, zone, press and other documented coverage families;
- safety shells and coverage rotations when available;
- blitz/pressure tendencies and protection response;
- fronts, box counts, gap structures and run concepts;
- player alignment, route concepts and offensive personnel.

Ask both directions:
- How has this player performed against this scheme?
- How often does the opponent use it, and with what personnel?
- Can the opponent's actual defenders execute it?
- Does the offense have a repeatable way to attack it?

Coverage and defender attribution must be sourced. Do not infer man/zone or an individual assignment from a generic play result. Report charting coverage, charting source and sample size. If the dataset is incomplete, say so.

## 7. Matchup synthesis

For each potential prop, answer:
1. What has the player produced in the last five appearances and over the season?
2. What opportunity and role accompanied that production?
3. What has the opponent allowed in its last five completed games and over the season?
4. Which specific players/archetypes has the opponent contained or struggled against?
5. Does this player's demonstrated skill set fit the opponent's weakness?
6. What do scheme, individual defenders and personnel indicate?
7. What game-specific circumstances could alter the expectation?
8. What evidence argues against the prop?
9. Is the actual market line and price verified, and by which sportsbook/source?

Rank evidence-supported likelihood first, then evaluate price/value separately. Keep reference thresholds separate from verified sportsbook lines. Never invent a market or attribute a line to a sportsbook without evidence.

## 8. Pregame/postgame firewall: no hindsight leakage

### Pregame record (immutable)
Before kickoff, persist:
- exact data cutoff and generation timestamp;
- source manifests/versions and retrieval timestamps;
- player/team samples and game-level context available at that time;
- injury, inactive and weather information known at that time;
- matchup reasoning, counter-evidence, uncertainty and missing data;
- exact market, line, price, sportsbook/source (if verified);
- projection, probability, confidence and model/code version.

Once frozen, a pregame record must never be silently recalculated using later information.

### Postgame audit (separate record)
After the game is final:
- append actual results and grading;
- inspect box score, play-by-play, game recap and other reliable evidence;
- explain what the pregame analysis got right or wrong;
- identify new facts, role changes, injuries, weather and unusual circumstances;
- distinguish good process/hit, good process/miss, poor process/hit and poor process/miss;
- record data gaps, model errors and hypotheses for future testing.

A fact discovered after kickoff may inform the postgame explanation and future records, but it must not be represented as known pregame. Preserve the original prediction, evidence and model version.

## 9. Learning and validation

Learning should improve future predictions without contaminating historical tests:
- evaluate predictions against the exact pregame line and market;
- measure calibration, hit rate, error and performance by position, market, line range and evidence factor;
- use out-of-sample / chronological validation; never train on a game's outcome to evaluate a prediction made for that same game;
- track sample sizes and uncertainty; avoid overreacting to small samples;
- version model logic, weights and data transformations;
- retain a reproducible audit trail of every change and its validation.

Postgame labels are diagnostic evidence, not automatic causal explanations. A lucky hit is not proof of a good model, and a miss is not proof that the reasoning was bad.

## 10. Data acquisition and targeted research

Use existing free datasets and pipeline sources first. Reuse validated historical evidence rather than repeatedly researching it. Search the web only to fill material gaps or verify time-sensitive information, using specific player/team/opponent/date/season queries.

Prioritize official team/NFL reports, reliable box scores and play-by-play, reputable game recaps, and documented charting/analytics providers. Record the source and publication time. Cross-check conflicts. Respect source coverage limitations and licensing/terms.

If a field cannot be sourced reliably, expose it as missing. Do not fabricate weather, injury status, route participation, coverage, defender assignment or sportsbook prices.

## 11. Efficiency and implementation principles

- Store raw source data once; normalize it once; reuse derived game/player/team records.
- Build reusable game-level aggregates, player histories and matchup features.
- Refresh only stale or missing sources where safe, while preserving full-refresh validation.
- Keep source facts, calculated metrics, analyst interpretations and predictions in distinct fields.
- Use a staged implementation: data integrity and defensive aggregation first; missing player stats and longest reception next; context and scheme enrichment after source audits; then prediction and learning validation.
- Preserve existing useful functionality and the current repository. Do not create a duplicate project.
- Prefer free, reliable sources. No paid API is required by this specification.

## 12. Initial research scope and exclusions

The current narrowed prop workflow prioritizes QB passing/rushing, RB rushing/receiving, WR/TE receiving/receptions, and longest reception as a separate market. Do not include touchdown props, defensive player props, longest completion or longest rush in that narrowed card unless the user explicitly changes scope. Other existing project features may remain in the code but must not be confused with the active research scope.

## Definition of done

A matchup evaluation is not complete unless it shows:
- exact samples, denominators and cutoff;
- game-by-game and season-level evidence;
- relevant circumstances and personnel;
- opponent positional and player-specific analysis;
- scheme/coverage evidence or an explicit data gap;
- supporting and opposing evidence;
- source provenance and confidence status;
- an immutable pregame record and a separate postgame audit when results become available.
