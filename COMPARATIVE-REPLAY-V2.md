# Comparative prop replay v2 — development experiment
Separate branch, research only. Do not merge into existing ranking or deploy.
V1 results remain unchanged. V2 defines a broader *new* reference candidate pool;
compare the five policies within V2, not absolute rates across unequal pools.

## Preregistered rules
- Same historical cutoff as v1 (no target or same-week results; weeks 11–14 capped
  at week 10). Source snapshot is retrospective, not an archived as-of-kickoff feed.
- Run all 208 weeks 1–14 games and three specified week 15 development games where
  completed data is present. Saturday screenshot scores are independent user-supplied
  postgame comparison values only; check them against the refreshed schedule and
  require both teams' player and snap coverage plus play-by-play before replaying.
- Only existing pregame betting-universe role qualifications, audits, and availability
  gates apply. No unknown-as-zero, no duplicate row or conflicting position substitution.
- Market scope recorded in code: QB pass/rush statistics, TDs, INT, attempts,
  completions, longest, combined; RB both rush and receiving, WR/TE receiving,
  TDs, defensive sacks only, field goals. No return markets. Scorer is yes-only;
  it counts rushing or receiving TD rather than passing TD.
- Last five appearances, require >=4 known observations and >=2 positive opportunity
  observations. Whole/half median reference lines (zero-median counts use 0.5).
  These are *not sportsbook odds, lines or probability estimates*. Pushes reported.
- Same candidate pool: original ties over; season tie break; season break then abstain
  in double ties; abstain in all recent ties; season-break abstention plus positive
  opponent support. Opportunity-comparable opponent observations per position and prop:
  last five prior opponent games, choose comparison by opportunity before value,
  at least three decisive comparable games. Missing evidence is not supportive.
- Save every selection plus SHA-256 before reading target outcome; grade separately.
  For each policy report top 1/3/5/10 and all, hits, misses, pushes, missing,
  selection counts and matched original-side results on the same identities.
  Compare opponent support vs contradiction vs neutral vs missing, by position,
  market and side. Preserve examples of both hits and misses with strongest evidence.
- No test on real-money ROI or reliable confidence without independent historical
  market prices and verified timestamped pregame sources.

## Prospective test
Sunday and later games are untouched prospective tests only if candidate rules,
thresholds and eligible source records are frozen before kickoff, official
availability/identity and actual line/time captured separately and verified, and
the original rank and variants frozen without outcome information. Hold unresolved
injuries and source conflicts. Capture any candidate abstentions and missed windows.
Grade afterward without edits and compare sample sizes, paired outcomes, coverage,
and uncertainty. Do not tune on these results and then relabel them as independent.
This retrospective workflow intentionally does not create production frozen picks
or claim that a prospective test has occurred. A forward capture must be done separately.
