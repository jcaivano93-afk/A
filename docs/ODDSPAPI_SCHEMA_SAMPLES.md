# OddsPapi family schema samples

2026-12-31. One smallest valid JSON payload per normalized family below 2 MB. Object root keys or first array element object keys, limited to 50. Not exhaustive; large market dictionary excluded. Keys may be dynamic IDs. No predictive eligibility implied.

## fixtures_cin_#_w#_w#
Sample: `fixtures_cin_2026_w01_w16`; root: array.

`hasOdds`, `sportId`, `seasonId`, `statusId`, `fixtureId`, `sportName`, `startTime`, `updatedAt`, `statusName`, `trueEndTime`, `categoryName`, `categorySlug`, `tournamentId`, `trueStartTime`, `participant1Id`, `participant2Id`, `tournamentName`, `tournamentSlug`, `participant1Abbr`, `participant1Name`, `participant2Abbr`, `participant2Name`, `externalProviders`, `participant1ShortName`, `participant2ShortName`

## fixtures_nfl_#_w#_request#
Sample: `fixtures_nfl_2026_w17_request37`; root: array.

`hasOdds`, `sportId`, `seasonId`, `statusId`, `fixtureId`, `sportName`, `startTime`, `updatedAt`, `statusName`, `trueEndTime`, `categoryName`, `categorySlug`, `tournamentId`, `trueStartTime`, `participant1Id`, `participant2Id`, `tournamentName`, `tournamentSlug`, `participant1Abbr`, `participant1Name`, `participant2Abbr`, `participant2Name`, `externalProviders`, `participant1ShortName`, `participant2ShortName`

## fixtures_nfl_#_w#_w#
Sample: `fixtures_nfl_2026_w01_w16`; root: array.

`hasOdds`, `sportId`, `seasonId`, `statusId`, `fixtureId`, `sportName`, `startTime`, `updatedAt`, `statusName`, `trueEndTime`, `categoryName`, `categorySlug`, `tournamentId`, `trueStartTime`, `participant1Id`, `participant2Id`, `tournamentName`, `tournamentSlug`, `participant1Abbr`, `participant1Name`, `participant2Abbr`, `participant2Name`, `externalProviders`, `participant1ShortName`, `participant2ShortName`

## identity_#_bateman_candidate_v#
Sample: `identity_2198118_bateman_candidate_v1`; root: object.

`id`, `gsis`, `games`, `status`, `candidate`

## identity_#_walker_candidate_v#
Sample: `identity_2025775_walker_candidate_v1`; root: object.

`id`, `gsis`, `weeks`, `status`, `candidate`, `offensive_snaps`

## identity_#_washington_candidate_v#
Sample: `identity_1695371_washington_candidate_v1`; root: object.

`id`, `source`, `status`, `evidence`, `named_lines`

## identity_final_five_candidates_v#
Sample: `identity_final_five_candidates_v1`; root: array.

`id`, `gsis`, `name`, `status`, `evidence`, `eligible_for_confirmed_backtest`

## identity_kicker_candidates_participation_v#
Sample: `identity_kicker_candidates_participation_v1`; root: array.

`id`, `game`, `gsis`, `made`, `name`, `team`, `attempts`

## identity_master_primary_v#
Sample: `identity_master_primary_v1`; root: array.

`id`, `gsis`, `name`, `status`, `evidence`, `observations`

## identity_qb_candidates_schedule_roster_v#
Sample: `identity_qb_candidates_schedule_roster_v1`; root: array.

`id`, `gsis`, `name`, `team`, `status`, `observations`, `roster_weeks`

## identity_qb_game_participation_v#
Sample: `identity_qb_game_participation_v1`; root: array.

`id`, `game`, `gsis`, `name`, `yards`, `status`, `attempts`, `partial_game_review`

## identity_rb_candidates_depth_participation_v#
Sample: `identity_rb_candidates_depth_participation_v1`; root: array.

`id`, `game`, `gsis`, `name`, `status`, `carries`, `targets`, `depth_rank`, `alternative`

## identity_receiver_extended_market_candidates_v#
Sample: `identity_receiver_extended_market_candidates_v1`; root: array.

`id`, `gsis`, `name`, `team`, `status`, `market_weeks`, `positive_snap_weeks`

## identity_ten_receivers_candidates_v#
Sample: `identity_ten_receivers_candidates_v1`; root: array.

`id`, `gsis`, `name`, `status`, `evidence`, `strength`

## inferred_main_id#_draftkings_v#
Sample: `inferred_main_id1400003171515762_draftkings_v1`; root: array.

`rn`, `line`, `stat`, `fixture`, `minutes`, `imbalance`, `market_id`, `player_id`, `over_price`, `under_price`

## live_id#_draftkings_request#
Sample: `live_id1400003171516206_draftkings_request21`; root: object.

`hasOdds`, `sportId`, `seasonId`, `statusId`, `fixtureId`, `startTime`, `updatedAt`, `trueEndTime`, `tournamentId`, `bookmakerOdds`, `trueStartTime`, `participant1Id`, `participant2Id`

## matchup_primary_id#_v#
Sample: `matchup_primary_id1400003171515762_v1`; root: array.

`away`, `gsis`, `home`, `line`, `name`, `stat`, `fixture`, `kickoff`, `minutes`, `market_id`, `player_id`, `line_class`, `over_price`, `under_price`, `identity_status`

## matchup_review_id#_v#
Sample: `matchup_review_id1400003171515762_v1`; root: array.

`away`, `gsis`, `home`, `line`, `name`, `stat`, `week`, `fixture`, `game_id`, `kickoff`, `minutes`, `position`, `market_id`, `player_id`, `line_class`, `over_price`, `under_price`, `roster_source`, `roster_status`, `historical_gsis`, `historical_team`, `identity_cohort`, `identity_status`, `roster_match_count`, `availability_review`

## matchup_roster_id#_v#
Sample: `matchup_roster_id1400003171515762_v1`; root: array.

`away`, `gsis`, `home`, `line`, `name`, `stat`, `week`, `fixture`, `game_id`, `kickoff`, `minutes`, `position`, `market_id`, `player_id`, `line_class`, `over_price`, `under_price`, `roster_status`, `historical_gsis`, `historical_team`, `identity_status`, `roster_match_count`

## players_football_en
Sample: `players_football_en`; root: object.

`participants`

## snapshot_id#_draftkings_v#
Sample: `snapshot_id1400003171515762_draftkings_v1`; root: array.

`line`, `side`, `stat`, `quote`, `cutoff`, `minutes`, `market_id`, `player_id`, `outcome_id`
