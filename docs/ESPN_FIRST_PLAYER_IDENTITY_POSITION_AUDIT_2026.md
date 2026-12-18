# ESPN-first player identity and position reconciliation — 2026

**Audit date:** 2026-12-18  
**Status:** evidence-only review; no production code, candidate eligibility, historical grades, or frozen predictions changed.

## Source policy

ESPN is the preferred source for NFL player identity, primary position, team and transactions. Firecrawl was used to search and retrieve ESPN's 2026 player records and ESPN's own transaction feed.

Primary ESPN endpoints used:

- 2026 athlete record: `https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/2026/athletes/{ESPN_ATHLETE_ID}`
- NFL transactions: `https://site.api.espn.com/apis/site/v2/sports/football/nfl/transactions?limit=500&page={1..6}`
- ESPN player search results link to `https://www.espn.com/nfl/player/_/id/{ESPN_ATHLETE_ID}/...`

The athlete record supplies ESPN's 2026 canonical player name and broad position. It is **not** a historical depth-chart snapshot. The transactions feed supplies dated roster moves and is used to reconstruct team affiliation as of a target kickoff. A current team label must never be back-projected to an earlier game.

## Important limitation on the original audit input

The initial 34,008-row roster/depth-chart linkage report was generated from a non-ESPN data pipeline. Because that input is not accepted as a source of truth, its population totals, unmatched-row counts, and cross-tabs are **not certified ESPN totals**. They were used only as a lead list to identify records for ESPN verification and to cross-check the saved replay artifact. Do not use the original report's aggregate numbers as authoritative until the complete population is rebuilt from ESPN-derived records.

## ESPN 2026 position checks

Firecrawl retrieved the ESPN 2026 athlete record for all 64 distinct ESPN athlete IDs appearing in the old position-role flag list. Every ID resolved to the same full player name as the lookup row. The table below records ESPN's primary position; it deliberately does not replace historical team-chart slots such as LDE, RDE, WLB, SLB or RILB.

| Player | ESPN athlete ID | ESPN 2026 primary position |
|---|---:|---|
| A.J. Epenesa | 4240585 | DE |
| Adam Prentice | 3929914 | FB |
| Alec Ingold | 3917668 | FB |
| Andre Jones Jr. | 4249214 | LB |
| Andrew Beck | 3125107 | FB |
| Andrew Farmer II | 4394894 | DE |
| Ben VanSumeren | 4372070 | FB |
| Benton Whitley | 4247722 | LB |
| Brady Russell | 4243176 | FB |
| Braiden McGregor | 4429005 | DE |
| Cameron Jordan | 13971 | DE |
| Cameron Thomas | 4361510 | DE |
| Chop Robinson | 4431586 | LB |
| Chris Braswell | 4428989 | DE |
| Connor Heyward | 4241961 | FB |
| Cooper McDonald | 4567826 | LB |
| D.J. Wonnum | 4038849 | LB |
| DJ Herman | 4685116 | FB |
| David Bailey | 4685248 | LB |
| Dawuane Smoot | 3042476 | LB |
| Derrick Moore | 4685461 | DE |
| Eku Leota | 4361272 | LB |
| Ethan Burke | 4908867 | LB |
| Ethan Downs | 4431534 | LB |
| Hunter Luepke | 4383396 | FB |
| Isaiah Simmons | 4035462 | S |
| Jack Pyburn | 4837252 | LB |
| Jalen McLeod | 4576129 | LB |
| Jared Ivey | 4605478 | LB |
| Jaylen Harrell | 4429058 | LB |
| Jermaine Johnson II | 4567962 | DE |
| Jihad Ward | 3115914 | LB |
| Jonathan Garvin | 4240655 | DE |
| Jordan Burch | 4428996 | LB |
| Joseph Ossai | 4362094 | DE |
| Josh Sweat | 3693166 | LB |
| Joshua Uche | 4046528 | LB |
| KJ Henry | 4360308 | LB |
| Keldric Faulk | 4870707 | DE |
| Kingsley Enagbare | 4362840 | LB |
| Kwity Paye | 4258194 | DE |
| Kyle Juszczyk | 16002 | FB |
| Kyle Louis | 4880273 | LB |
| Malcolm Koonce | 4239719 | DE |
| Matthew Judon | 3961466 | DE |
| Max Bredeson | 4878695 | FB |
| Maxx Crosby | 3916655 | DE |
| Michael Burton | 2515270 | FB |
| Myles Cole | 4365303 | DE |
| Nate Lynn | 4574142 | DE |
| Oluwafemi Oladejo | 4876057 | DE |
| Patrick Ricard | 2975417 | FB |
| Quinton Bell | 3933407 | DE |
| Reggie Gilliam | 4039505 | FB |
| Riley Nowakowski | 4693370 | FB |
| Riley Wilson | 4613029 | LB |
| Robbie Ouzts | 4691688 | FB |
| Samson Ebukam | 3045527 | DE |
| Scott Matlock | 4373684 | FB |
| Trevor Nowaske | 5144894 | LB |
| Tyler Baron | 4692555 | DE |
| Tyree Wilson | 4372533 | DE |
| Tyrus Wheat | 4689333 | LB |
| Will McDonald IV | 4361767 | DE |

### What the position flags mean

The old flag list contained 630 rows across these broad role groups. Comparing those flagged IDs with ESPN's 2026 primary positions yielded:

| Old roster label → old chart role | Flag rows | ESPN primary-position breakdown |
|---|---:|---|
| RB → FB | 204 | ESPN lists the 16 involved players as FB |
| TE → FB | 2 | Riley Nowakowski is FB |
| LB → LDE/RDE | 338 | 179 LB; 159 DE |
| DL → WLB/SLB | 84 | 73 DE; 11 LB |
| DB → RILB | 2 | 2 S |

These are **position/role disagreements, not player-ID conflicts**. ESPN confirms that fullbacks were being carried under RB/TE labels in the old rows, while edge and hybrid defensive roles legitimately span different primary-position labels. Preserve both values: ESPN primary position and the historical team-chart role. Do not collapse a DE/LB hybrid or a FB/RB usage role into one lossy field.

The 16 ESPN fullbacks in the RB-flag group appeared 176 times in the saved replay's offensive-player universe (15 players had at least one universe appearance; Robbie Ouzts had none). Riley Nowakowski also accounts for the two TE-to-FB flag rows. None of these fullbacks appears in the saved candidate recommendations. The universe was nevertheless classifying these players as RB or TE, so the primary-position discrepancy is material to the player-position audit even though it did not create a recommended pick in this replay.

## ESPN transaction reconciliation of the seven cross-team cases

The ESPN transaction feed was retrieved through Firecrawl on 2026-12-18. Target-game kickoff and legacy row details below are cross-checks against the saved 2026 replay/audit artifacts, not independent ESPN roster snapshots.

| Player | ESPN transaction record | Target game / kickoff | Old row assignment | ESPN-first conclusion |
|---|---|---|---|---|
| Jared Wayne (WR, ESPN 4430681) | Miami claimed him from Houston on Oct. 13; Houston waived him Oct. 12. | Week 6, HOU–JAX, Oct. 18 13:30Z | HOU | Confirmed team correction: Miami before kickoff. The saved offensive-player universe still listed him as HOU in Week 6. |
| Emari Demercado (RB, ESPN 4362478) | Houston claimed him from Dallas on Oct. 28; Dallas waived him Oct. 27. | Week 8, ARI–DAL, Nov. 1 18:00Z | DAL | Confirmed team correction: Houston before kickoff. The saved offensive-player universe still listed him as DAL in Week 8. |
| DeForest Buckner (DT, ESPN 2971282) | San Francisco acquired him from Indianapolis on Oct. 28. | Week 8, IND–JAX, Nov. 1 18:00Z | IND | Confirmed team correction: San Francisco before kickoff. Defensive watch only; not an offensive prop candidate. |
| Jacoby Brissett (QB, ESPN 2578570) | Baltimore acquired him from Arizona on Nov. 6. | Week 9, ARI–SEA, Nov. 8 21:25Z | ARI | Confirmed team correction: Baltimore before kickoff. No appearance in the saved offensive-player universe or candidate list. |
| Jamree Kromah (DE, ESPN 4372463) | Miami claimed him from Chicago Oct. 30; Miami waived him Nov. 16; Cleveland claimed him Nov. 17. Chicago later signed him to its practice squad Dec. 8. | Week 11, MIA–BUF, Nov. 22 18:00Z | MIA | Confirmed team correction: Cleveland before kickoff. His later Chicago profile/team listing must not be back-projected to Week 11. Defensive watch only. |
| Jack Stoll (TE, ESPN 4034862) | San Francisco signed him to its practice squad Sept. 16; the Rams signed him from San Francisco's practice squad Nov. 28. | Week 12, SEA–SF, Nov. 29 21:25Z | SF | Confirmed team correction: Rams before kickoff. The older audit also had multiple weeks where he was absent from the latest depth-chart snapshot; that is chart coverage, not proof he was off the roster. |
| Laken Tomlinson (G, ESPN 2512477) | Dallas signed him to its practice squad Sept. 9; Green Bay's official transaction feed records the signing from Dallas on Sept. 28. ESPN reported the expected Packers move on Sept. 26. | Week 3, BAL–DAL, Sept. 27 20:25Z | DAL | **Unresolved timing case, not a confirmed correction.** The official transaction date is after kickoff, although ESPN had reported the expected move beforehand. Do not assign him to Green Bay pregame without a dated ESPN roster record proving the move was effective before kickoff. |

### Saved replay impact

The saved Weeks 1–14 replay artifact contains **1,226 candidate records across 137 games**.

- None of the seven cross-team players appears as a candidate recommendation.
- Jared Wayne and Emari Demercado were both included in the offensive-player universe in the affected weeks, under the wrong team (Wayne as HOU in Week 6; Demercado as DAL in Week 8). These are two confirmed team-assignment errors in the evaluated player universe, but neither became a candidate recommendation.
- Buckner and Kromah appear only in the defensive snap-role watch, not the offensive recommendation pool.
- Brissett, Stoll and Tomlinson do not appear in the saved offensive-player universe.
- No historical candidate, projection, result, grade or frozen prediction was rewritten.

This establishes **zero direct recommendation-record changes** from the seven cases in this saved replay, but it does not prove there was zero effect on every excluded-player or no-bet decision outside the saved universe audit.

## Missing identifiers by position

The legacy audit input contained 14 weekly rows with neither a GSIS nor an ESPN ID:

| Player | Rows | Old listed position/team | ESPN 2026 identity found |
|---|---:|---|---|
| Al-Jay Henderson | 13 | RB, NYJ | ESPN athlete 4599158; ESPN lists RB and New York Jets |
| Spencer Triplett | 1 | LS, LAC | ESPN athlete 4688823; ESPN lists LS and Los Angeles Chargers |

These two identities can be keyed safely by ESPN athlete ID. ESPN does not expose a GSIS ID in these athlete records, so this does **not** recover the missing GSIS identifier; it supplies a verified ESPN identity key instead.

A separate legacy-input group contained 148 rows without an ESPN ID across 38 distinct names. Its position distribution was RB 50, DB 43, LB 30, DL 17, WR 3, TE 3, OL 1 and LS 1. Those figures remain provisional because the underlying roster input is not accepted as authoritative. Firecrawl located ESPN player-profile search results for 13 of the first 19 names searched; the second search batch could not be run after the Firecrawl credit allowance was exhausted. Al-Jay Henderson and Spencer Triplett were separately resolved to ESPN athlete IDs. The remaining names must stay unresolved until ESPN 2026 profiles or roster/transaction records are checked.

## Next data-model rule

For future source reconciliation, store these separately:

1. **ESPN athlete ID** — canonical identity key where available.
2. **ESPN 2026 primary position** — broad ESPN position category from the athlete record.
3. **Historical team affiliation** — reconstructed from ESPN transactions and dated ESPN roster evidence as of kickoff.
4. **Historical depth-chart role/slot** — retained as a separate scheme/usage label when a dated ESPN chart exists.
5. **Raw source fields and provenance** — never overwrite them; append corrections with source URL, retrieved time and effective date.

Unknown historical team/position remains unknown. Current ESPN profile fields must not be back-projected to earlier kickoffs. No position correction should silently rewrite past candidate records or prediction grades.
