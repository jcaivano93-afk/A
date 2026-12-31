# OddsPapi archive format and family inventory

2026-12-31. 29 history records valid JSON; dictionary 249 records: 220 valid JSON, 29 CSV matchup payloads sharing 20 columns and 4482 newline characters. CSV header: game_id,week,fixture,kickoff,minutes,name,player_id,historical_gsis,historical_team,position,stat,line,over_price,under_price,market_id,line_class,identity_status,identity_cohort,roster_status,availability_review. Preserve all originals; do not assume unique observations or pregame eligibility. Family patterns normalize numeric sequences; not semantic deduplication. Full recursive extraction pending after combined query failed.

| Family pattern | Records | Min bytes | Max bytes |
|---|---:|---:|---:|
| matchup_roster_id#_v# | 87 | 36503 | 119639 |
| matchup_primary_id#_v# | 29 | 24393 | 78114 |
| csv_matchup_id#_v# | 29 | 18479 | 58436 |
| snapshot_id#_draftkings_v# | 29 | 316338 | 1071632 |
| matchup_review_id#_v# | 29 | 43826 | 139397 |
| inferred_main_id#_draftkings_v# | 29 | 13743 | 43428 |
| identity_qb_game_participation_v# | 1 | 3307 | 3307 |
| identity_rb_candidates_depth_participation_v# | 1 | 633 | 633 |
| identity_receiver_extended_market_candidates_v# | 1 | 396 | 396 |
| identity_ten_receivers_candidates_v# | 1 | 413 | 413 |
| markets_en | 1 | 23154525 | 23154525 |
| identity_kicker_candidates_participation_v# | 1 | 368 | 368 |
| identity_#_washington_candidate_v# | 1 | 333 | 333 |
| fixtures_nfl_#_w#_request# | 1 | 14078 | 14078 |
| players_football_en | 1 | 1563674 | 1563674 |
| identity_master_primary_v# | 1 | 36406 | 36406 |
| fixtures_cin_#_w#_w# | 1 | 13899 | 13899 |
| identity_#_bateman_candidate_v# | 1 | 1949 | 1949 |
| identity_qb_candidates_schedule_roster_v# | 1 | 1218 | 1218 |
| fixtures_nfl_#_w#_w# | 1 | 221667 | 221667 |
| live_id#_draftkings_request# | 1 | 1252029 | 1252029 |
| identity_final_five_candidates_v# | 1 | 1058 | 1058 |
| identity_#_walker_candidate_v# | 1 | 162 | 162 |