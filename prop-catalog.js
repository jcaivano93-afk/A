'use strict';

// Markets are generated only where the normalized nflverse player feed can
// provide player-game observations. A catalog entry is not a claim that a
// sportsbook currently offers that market.
const PROPS_BY_POS = {
  QB: ['passing_yards','passing_tds','completions','attempts','interceptions','sacks_suffered','rushing_yards','rush_attempts','rushing_tds','pass_rush_yards','longest_pass','longest_completion','longest_rush','fumbles_lost'],
  RB: ['rushing_yards','rush_attempts','rushing_tds','anytime_td','receiving_yards','receptions','targets','receiving_tds','rush_rec_yards','longest_reception','longest_rush','fumbles_lost','kickoff_returns','kickoff_return_yards','punt_returns','punt_return_yards','return_attempts','return_yards','special_teams_tds'],
  WR: ['receiving_yards','receptions','targets','receiving_tds','anytime_td','rush_rec_yards','longest_reception','longest_rush','rushing_yards','rush_attempts','fumbles_lost','kickoff_returns','kickoff_return_yards','punt_returns','punt_return_yards','return_attempts','return_yards','special_teams_tds'],
  TE: ['receiving_yards','receptions','targets','receiving_tds','anytime_td','rush_rec_yards','longest_reception','longest_rush','fumbles_lost','special_teams_tds'],
  FB: ['rushing_yards','rush_attempts','rushing_tds','anytime_td','receiving_yards','receptions','targets','receiving_tds','rush_rec_yards','longest_reception','longest_rush','fumbles_lost','kickoff_returns','kickoff_return_yards','punt_returns','punt_return_yards','return_attempts','return_yards','special_teams_tds'],
  DL: ['tackles_combined','tackles_solo','tackles_assists','sacks','tackles_for_loss','qb_hits','forced_fumbles','fumble_recoveries','defensive_interceptions','defensive_safeties','blocked_punts','blocked_extra_points','blocked_field_goals'],
  LB: ['tackles_combined','tackles_solo','tackles_assists','sacks','tackles_for_loss','qb_hits','forced_fumbles','fumble_recoveries','defensive_interceptions','passes_defended','defensive_safeties','blocked_punts','blocked_extra_points','blocked_field_goals'],
  DB: ['tackles_combined','tackles_solo','tackles_assists','defensive_interceptions','passes_defended','forced_fumbles','fumble_recoveries','defensive_tds','defensive_safeties','blocked_punts','blocked_extra_points','blocked_field_goals','kickoff_returns','kickoff_return_yards','punt_returns','punt_return_yards','return_attempts','return_yards','special_teams_tds'],
  K: ['fg_made','fg_attempts','fg_long','xp_made','xp_attempts','kicking_points'],
  P: ['punts','punt_yards','punt_inside_20','punt_touchbacks'],
};

const COUNT_PROPS = new Set([
  'completions','attempts','interceptions','passing_tds','anytime_td','sacks_suffered','kicking_points','rush_attempts','rushing_tds',
  'receptions','targets','receiving_tds','fumbles_lost','sacks','tackles_combined',
  'tackles_solo','tackles_assists','tackles_for_loss','qb_hits','forced_fumbles',
  'fumble_recoveries','defensive_interceptions','passes_defended','defensive_tds','defensive_safeties','blocked_punts','blocked_extra_points','blocked_field_goals',
  'fg_made','fg_attempts','xp_made','xp_attempts','punts','punt_inside_20','punt_touchbacks','punt_returns','kickoff_returns','return_attempts','special_teams_tds'
]);

function normalizePosition(position) {
  const p = String(position || '').toUpperCase();
  if (['DE','DT','NT','EDGE','ED'].includes(p)) return 'DL';
  if (['ILB','OLB','MLB','LOLB','ROLB'].includes(p)) return 'LB';
  if (['CB','S','FS','SS','DB'].includes(p)) return 'DB';
  if (p === 'FB') return 'FB';
  return p;
}

module.exports = { PROPS_BY_POS, COUNT_PROPS, normalizePosition };
