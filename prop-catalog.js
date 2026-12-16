'use strict';

// Markets are generated only where the normalized nflverse player feed can
// provide player-game observations. A catalog entry is not a claim that a
// sportsbook currently offers that market.
const PROPS_BY_POS = {
  QB: ['passing_yards','passing_tds','completions','attempts','interceptions','sacks_suffered','rushing_yards','rush_attempts','rushing_tds','pass_rush_yards','longest_pass','longest_completion','longest_rush'],
  RB: ['rushing_yards','rush_attempts','rushing_tds','anytime_td','receiving_yards','receptions','targets','receiving_tds','rush_rec_yards','longest_reception','longest_rush','kickoff_returns','kickoff_return_yards','punt_returns','punt_return_yards','return_attempts','return_yards','special_teams_tds'],
  WR: ['receiving_yards','receptions','targets','receiving_tds','anytime_td','rush_rec_yards','longest_reception','longest_rush','rushing_yards','rush_attempts','kickoff_returns','kickoff_return_yards','punt_returns','punt_return_yards','return_attempts','return_yards','special_teams_tds'],
  TE: ['receiving_yards','receptions','targets','receiving_tds','anytime_td','rush_rec_yards','longest_reception','longest_rush','special_teams_tds'],
  FB: ['rushing_yards','rush_attempts','rushing_tds','anytime_td','receiving_yards','receptions','targets','receiving_tds','rush_rec_yards','longest_reception','longest_rush','kickoff_returns','kickoff_return_yards','punt_returns','punt_return_yards','return_attempts','return_yards','special_teams_tds'],
  DL: ['sacks'],
  LB: ['sacks'],
  DB: ['sacks'],
  K: ['fg_made','fg_attempts','fg_long','xp_made','xp_attempts','kicking_points'],
  P: ['punts','punt_yards','punt_inside_20','punt_touchbacks'],
};

const COUNT_PROPS = new Set([
  'completions','attempts','interceptions','passing_tds','anytime_td','sacks_suffered','kicking_points','rush_attempts','rushing_tds',
  'receptions','targets','receiving_tds','sacks','tackles_combined',
  'tackles_solo','tackles_assists','tackles_for_loss','qb_hits','forced_fumbles',
  'fumble_recoveries','defensive_interceptions','passes_defended','defensive_tds','defensive_safeties','blocked_punts','blocked_extra_points','blocked_field_goals',
  'fg_made','fg_attempts','xp_made','xp_attempts','punts','punt_inside_20','punt_touchbacks','punt_returns','kickoff_returns','return_attempts','special_teams_tds'
]);

// Defensive player markets are intentionally limited to sacks. QB
// interceptions remain an offensive/QB prop; defensive interceptions are not
// offered as a market. Keep this guard separate from the stat feed, which may
// still retain defensive statistics for research/context.
const DEFENSIVE_POSITIONS = new Set(['DL', 'LB', 'DB']);
const ALLOWED_DEFENSIVE_PROPS = new Set(['sacks']);

function isAllowedPropForPosition(position, prop) {
  const p = normalizePosition(position);
  if (['fumbles_lost','fumbles','forced_fumbles','fumble_recoveries'].includes(prop)) return false;
  if (prop === 'defensive_interceptions') return false;
  if (['tackles_combined','tackles_solo','tackles_assists','tackles_for_loss','qb_hits','passes_defended','defensive_tds','defensive_safeties','blocked_punts','blocked_extra_points','blocked_field_goals'].includes(prop)) return false;
  if (prop === 'interceptions' && p !== 'QB') return false;
  if (DEFENSIVE_POSITIONS.has(p)) return ALLOWED_DEFENSIVE_PROPS.has(prop);
  if (prop === 'defensive_interceptions' || prop === 'tackles_combined' ||
      prop === 'tackles_solo' || prop === 'tackles_assists' ||
      prop === 'tackles_for_loss' || prop === 'qb_hits' ||
      prop === 'forced_fumbles' || prop === 'fumble_recoveries' ||
      prop === 'passes_defended' || prop === 'defensive_tds' ||
      prop === 'defensive_safeties' || prop === 'blocked_punts' ||
      prop === 'blocked_extra_points' || prop === 'blocked_field_goals') return false;
  return true;
}

function normalizePosition(position) {
  const p = String(position || '').toUpperCase();
  if (['DE','DT','NT','EDGE','ED'].includes(p)) return 'DL';
  if (['ILB','OLB','MLB','LOLB','ROLB'].includes(p)) return 'LB';
  if (['CB','S','FS','SS','DB'].includes(p)) return 'DB';
  if (p === 'FB') return 'FB';
  return p;
}

module.exports = { PROPS_BY_POS, COUNT_PROPS, normalizePosition, isAllowedPropForPosition, DEFENSIVE_POSITIONS, ALLOWED_DEFENSIVE_PROPS };
