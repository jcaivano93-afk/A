# Backfield return study v1 — results (December 20, 2026)

## Reproducibility
- Code commit: 2b1316baf7284d6ef4acc5b8f8baf18885862b46
- Workflow: https://github.com/jcaivano93-afk/A/actions/runs/50588169277 (success).
- Artifact 17350123999; downloaded ZIP SHA-256 9a51884b22a956a0ce542dab2cd893cb8fca7ba80dad6a7402729b4a68d98b01 verified.
- Nine new local tests, sixteen combined injury/backfield tests passed. Source restore and existing regression suite passed in workflow.
- Input restored from the existing source manifest completed 2026-12-20T03:00:11.357Z; player stats and snaps fetched earlier on Dec 19. 418 recorded team-games (209 games, weeks 1–14 and Thursday week 15 only), 313 snap-linked recorded backfields, 105 recorded-stat-row-only. Saturday data absent from this snapshot.
- All recorded RB/FB stats considered, not just prior-ranked props. Data source is the existing nflverse-derived snapshot; not an independently certified roster, box-score or injury dataset. Weekly injury records lack row-level timestamps and daily practice dates. Return labels use observed subsequent offensive participation, so this sample is retrospective, not a pregame prediction cohort. Prior explicit out report plus no contrary observed prior offense does not independently prove inactivity.

## Descriptive results
15 returning events, 15 unique returners and team-games. Eleven returners with at least two pre-absence known appearances within five preceding team games; baseline is median of up to three. Twelve matched previous unique carry leaders with known current carries and observed current offensive participation.

| Metric | Return vs own baseline, n=11 median | Return below baseline | Previous carry leader vs absence game, n=12 median | Leader below absence game |
|---|---:|---:|---:|---:|
| Carries | 0 | 5/11 | -9 | 8/12 |
| Targets | 0 | 5/11 | -2 | 10/12 |
| Receptions | -1 | 6/11 | -2 | 10/12 |
| Touches | -0.5 | 6/11 | -7.5 | 9/12 |
| Rushing yards | -9 | 8/11 | -20 | 8/12 |
| Offensive snaps | -2 | 6/11 | -20 | 10/12 |
| Recorded RB/FB carry share (percentage points) | -0.22 | 6/11 | -30.38 | 9/12 |

Total recorded RB/FB team carries changed by a median of zero across 15 events (7 down, 1 same, 7 up). Changes in carries can reflect opportunity redistribution, total team volume, opponent, injury, personnel and other factors; no causal attribution. Eight paired cases had both adjacent backfields snap-linked (4/8 fell in carries, median -1; not complete proof of workload). Recorded share denominator is recorded RB/FB carries only, not all offensive plays. Eight previous leaders with sufficient preabsence comparison had median -5 carries relative to their own preabsence workload (5 down, 3 up).

Descriptive non-return comparison: 344 observed team-games with previous unique RB/FB carry leader observed on offense again and no detected return, 342 known changes. Median -1 carry, 188/342 down (55%). Not a matched or known healthy control; unknown injury events may exist. W1–10 return pairs: 3/6 fell, median -5; W11–14: 5/6 fell, median -9. Comparison median -1 in both periods. Current weekly practice labels: 12 full, 3 limited; no DNP. Among returners with own baseline, median carry change full -1 (n=8), limited 0 (n=3), so no monotonic practice-severity conclusion.

Post-hoc only: previous leaders with >=70% of recorded RB/FB carries in previous game fell in 6/7 return cases, median -12 carries; comparison 104/183 fell, median -1. Below 70%: 2/5 fell vs 84/159 comparison. Threshold chosen during exploration, not preregistered or validated; do not turn into a confidence percentage or fixed model rule.

## All detected events and independent carry-count cross-checks
Numbers are recorded carries in the immediate previous and target games, not sportsbook thresholds. Eleven of twelve matched pairs' carry totals independently agree with official team logs or boxes. One case (Abdullah) has a prior official 12-carry count, but target NFL log blank; team account confirms all 29 RB carries were Tuten/Dobbins. Target offensive participation itself remains unverified independently, so do not treat the blank as a verified individual zero. Returner identity, injury timing, snaps and all other metrics not comprehensively cross-checked.

| Week/team | Returning RB (target carries) | Previous carry leader | Prior → target | Independent carry source |
|---|---|---|---|---|
| 2 NE | TreVeyon Henderson (16) | Rhamondre Stevenson | 18 → 6 | https://www.patriots.com/team/players-roster/rhamondre-stevenson/logs/ |
| 5 WAS | Rachaad White (7) | Jacory Croskey-Merritt | 9 → 11 | https://www.commanders.com/team/players-roster/jacory-croskey-merritt/logs/ |
| 7 CLE | Dylan Sampson (6) | No uniquely identified leader | unknown | not paired |
| 7 PHI | Saquon Barkley (7) | Dameon Pierce | 12 → 14 | https://www.philadelphiaeagles.com/game-day/2026/reg-week6/panthers-at-eagles/box-score ; https://www.philadelphiaeagles.com/game-day/2026/reg-week7/cowboys-at-eagles/ |
| 8 ARI | Jeremiyah Love (9) | Tyler Allgeier | 8 → 11 | https://www.azcardinals.com/team/players-roster/tyler-allgeier/logs/2026/reg/ |
| 8 SEA | Zach Charbonnet (6) | Emanuel Wilson | 24 → unknown | not paired; missing offensive participation evidence |
| 10 ARI | Bam Knight (5) | Tyler Allgeier | 17 → 5 | https://www.azcardinals.com/team/players-roster/tyler-allgeier/logs/2026/reg/ |
| 10 TEN | Tyjae Spears (4) | Tony Pollard | 21 → 9 | https://www.tennesseetitans.com/team/players-roster/tony-pollard/logs/ |
| 11 NO | CJ Donaldson (1) | Travis Etienne | 8 → 14 | https://www.neworleanssaints.com/team/players-roster/travis-etienne/logs/ |
| 12 HOU | Woody Marks (7) | David Montgomery | 26 → 13 | https://www.houstontexans.com/team/players-roster/david-montgomery/logs/ |
| 13 KC | Kenneth Walker III (20) | Emmett Johnson | 17 → 1 | https://www.chiefs.com/team/players-roster/emmett-johnson/logs/ |
| 13 LAC | Keaton Mitchell (3) | Omarion Hampton | 22 → 16 | https://www.chargers.com/team/players-roster/omarion-hampton-x9967/logs/ |
| 14 DET | Isiah Pacheco (15) | Jahmyr Gibbs | 17 → unknown | not paired; missing offensive participation evidence |
| 14 JAX | Bhayshul Tuten (20) | Ameer Abdullah | 12 → 0 (snapshot only; current log blank) | https://www.jaguars.com/game-day/2026/reg-week13/jaguars-at-bears/ ; https://www.nfl.com/players/ameer-abdullah/stats/logs/ ; https://www.jaguars.com/news/five-key-plays-that-lifted-jaguars-to-27-9-victory-over-steelers |
| 14 NYG | Cam Skattebo (11) | Devin Singletary | 8 → 4 | https://www.giants.com/team/players-roster/devin-singletary/logs/ |

Jacksonville is a confounder example: their dated Week 14 inactive report confirms Tuten active after two missed games and newly signed J.K. Dobbins active (https://www.jaguars.com/news/in-and-out-2026-week-14-tuten-active-washington-inactive-for-jaguars-vs-steelers); Tuten had 20 carries, Dobbins nine, not necessarily a pure two-player redistribution. Excluding Abdullah's uncertain target participation leaves 7/11 matched leaders with fewer carries, not 8/12.

## Saturday case, outside this cohort
Official Bears game logs corroborate Swift's carry/yard totals W11–13 (13/51, 9/65, 12/35) and W15 (9/25); Monangai W11–15 (8/18, 8/15, 12/55, 21/82, 9/42). W14 Swift was inactive. His previous limited-practice/questionable report illustrates why weekly explicit "out" alone can miss a real inactive: require timestamped official inactives independent of final practice designation. The injury context report contains supporting links. On return, Swift had four catches for 40 yards; separate rushing from receiving. Compare Monangai to normal usage (8 median prior to absence) and exception (21), not simply last-game yards. Saturday is a known development case, not blind holdout evidence.

## Decision / next experiment
No ranking or production changes; no sportsbook lines, no calibrated confidence or betting edge. Preserve all existing ledgers and draft PR #72. Candidate feature: presence/absence-conditioned role baselines + returning player status/progression + teammate share change + opponent position-specific allowances and schedule strength + OL/defensive and weather changes. Obtain dated practice reports, official inactives and verified current lineup. Unknown severity remains unknown. Pre-register comparison with baseline on unseen chronological games, grade against real captured threshold/price where available; use actual logs with timestamps, a separate return/availability record, and compare both overs and unders. No retrospective tuning of the frozen ledgers.
