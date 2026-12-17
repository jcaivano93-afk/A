# Pregame information cutoff policy

Every target matchup receives its own historical information set. A game may contribute to a target study only when all of the following are true:

- It is a regular-season game.
- Its kickoff timestamp is valid and strictly earlier than the target game's kickoff.
- Both final score fields are present, indicating the game is complete.
- It is within the target's permitted week window.
- It is not the target game itself.

Games with missing kickoff timestamps or missing final scores are excluded rather than guessed. A game at the exact target kickoff is excluded. Postseason games are excluded from this regular-season study.

## Frozen holdout

For target games in Weeks 11–14, the eligible information set is capped at Week 10. Earlier kickoffs within Weeks 11–14 do not enter those studies. This preserves the existing frozen-method holdout.

For other target weeks, completed regular-season games through the target week may enter only when their kickoff was strictly earlier than the target kickoff. This permits a completed Thursday game to inform a Sunday target without allowing later Sunday games to leak backward.

## Shared eligible-game set

The same eligible game IDs filter:

- Player game statistics and appearance histories.
- Snap counts and snap-share histories.
- Play-by-play used for longest receptions, longest plays, and touchdown context.
- Defensive opponent-allowance aggregation.
- Historical player positions used to interpret play-by-play.

Player and snap histories are ordered by actual kickoff time, not week number alone, so multiple same-week appearances remain chronological.

## Frozen prediction audit trail

Each generated pick records its target game ID, target kickoff, cutoff week, holdout flag, eligible game IDs, and cutoff build time. The runtime also attaches the source manifest summary and deployment commit SHA when those values are available. The frozen matchup snapshot carries the same cutoff metadata.

A missing source manifest or model SHA is recorded as unavailable; it is not fabricated.

## Validation

The study-integrity tests cover:
- A completed Thursday game informing a Sunday target.
- Exclusion of later, same-time, unfinished, undated, and future-week games.
- Applying the same eligible set to stats, snaps, PBP, and schedule inputs.
- The Week 11–14 Week 10 holdout.
- Kickoff-time ordering for same-week player and snap histories.

The manual live-data audit also applies the same selector to every scheduled 2026 regular-season target game, checks eligible game links for leakage, and fails if it finds a selection violation. Games with missing target kickoff timestamps are reported separately because no target-specific prediction can be built for them.

These checks validate cutoff integrity, not prediction accuracy.


## Injury-report timing exception (nflverse 2025+)

The nflverse 2025+ injury export omits the per-row `date_modified` field. nflverse maintainers state that the upstream injury-report source does not provide a row timestamp and that NFL injury reports are submitted before that week's game. Therefore, an undated injury row may be used only when its `season` and `week` exactly match the target game. This is recorded as week-scoped pre-kickoff policy evidence, not as a fabricated timestamp. If a row does include `date_modified`, it must parse and be strictly earlier than target kickoff; malformed or post-kickoff timestamps are excluded. A missing player row remains unknown and is never interpreted as healthy. The source file itself must still have a verified fetch time before target kickoff under the normal source-cutoff check.

Reference: nflverse maintainers' explanation in [nflverse-rosters issue #100](https://github.com/nflverse/nflverse-rosters/issues/100), and the [nflverse injury data dictionary](https://nflreadr.nflverse.com/articles/dictionary_injuries.html).
