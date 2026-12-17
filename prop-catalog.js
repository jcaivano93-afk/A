'use strict';

// Markets are generated only where the normalized nflverse player feed can
// provide player-game observations. A catalog entry is not a claim that a
// sportsbook currently offers that market.
const PROPS_BY_POS = {
  QB: ['passing_yards','passing_tds','completions','interceptions','attempts','longest_pass','rushing_yards','rushing_tds','longest_rush','rush_attempts','anytime_td'],
  RB: ['rushing_yards','rushing_tds','longest_rush','rush_attempts','receiving_yards','receiving_tds','rush_rec_yards','receptions','targets','longest_reception','anytime_td'],
  WR: ['receiving_yards','receiving_tds','receptions','targets','longest_reception','anytime_td'],
  TE: ['receiving_yards','receiving_tds','receptions','targets','longest_reception','anytime_td'],
  FB: ['rushing_yards','rushing_tds','longest_rush','rush_attempts','receiving_yards','receiving_tds','rush_rec_yards','receptions','targets','longest_reception','anytime_td'],
  DL: ['sacks'],
  LB: ['sacks'],
  DB: ['sacks'],
  K: ['fg_made','fg_attempts','xp_made','xp_attempts'],
};

// Active recommendation markets are intentionally narrower than the full
// source/stat catalog. Excluded markets remain available for historical research,
// but cannot enter the current recommendation card.
const ACTIVE_RESEARCH_PROPS_BY_POS = {
  QB: ['passing_yards','completions','attempts','interceptions','rushing_yards','rush_attempts'],
  RB: ['rushing_yards','rush_attempts','receiving_yards','receptions','rush_rec_yards','longest_reception'],
  FB: ['rushing_yards','rush_attempts','receiving_yards','receptions','rush_rec_yards','longest_reception'],
  WR: ['receiving_yards','receptions','longest_reception'],
  TE: ['receiving_yards','receptions','longest_reception'],
};

const COUNT_PROPS = new Set([
  'completions','attempts','interceptions','passing_tds','anytime_td','sacks_suffered','kicking_points','rush_attempts','rushing_tds',
  'receptions','targets','receiving_tds','sacks','tackles_combined',
  'tackles_solo','tackles_assists','tackles_for_loss','qb_hits','forced_fumbles',
  'fumble_recoveries','defensive_interceptions','passes_defended','defensive_tds','defensive_safeties','blocked_punts','blocked_extra_points','blocked_field_goals',
  'fg_made','fg_attempts','xp_made','xp_attempts','punts','punt_inside_20','punt_touchbacks','special_teams_tds'
]);

// Defensive player markets are intentionally limited to sacks. QB
// interceptions remain an offensive/QB prop; defensive interceptions are not
// offered as a market. Keep this guard separate from the stat feed, which may
// still retain defensive statistics for research/context.
const DEFENSIVE_POSITIONS = new Set(['DL', 'LB', 'DB']);
const ALLOWED_DEFENSIVE_PROPS = new Set(['sacks']);

function isExcludedPlayer(player) {
  if (!player) return false;
  const name = String(player.full_name || player.display_name || player.name || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const team = String(player.team || player.club || '').toUpperCase();
  return team === 'NYG' && name === 'jameis winston';
}

function isAllowedPropForPosition(position, prop) {
  const p = normalizePosition(position);
  return Object.prototype.hasOwnProperty.call(PROPS_BY_POS, p) &&
    PROPS_BY_POS[p].includes(prop);
}

function isAllowedActiveResearchPropForPosition(position, prop) {
  const p = normalizePosition(position);
  return Array.isArray(ACTIVE_RESEARCH_PROPS_BY_POS[p]) &&
    ACTIVE_RESEARCH_PROPS_BY_POS[p].includes(prop) && isAllowedPropForPosition(p, prop);
}

function normalizePosition(position) {
  const p = String(position || '').toUpperCase();
  if (['DE','DT','NT','EDGE','ED'].includes(p)) return 'DL';
  if (['ILB','OLB','MLB','LOLB','ROLB'].includes(p)) return 'LB';
  if (['CB','S','FS','SS','DB'].includes(p)) return 'DB';
  if (p === 'FB') return 'FB';
  return p;
}

module.exports = { PROPS_BY_POS, ACTIVE_RESEARCH_PROPS_BY_POS, COUNT_PROPS, normalizePosition, isAllowedPropForPosition, isAllowedActiveResearchPropForPosition, isExcludedPlayer, DEFENSIVE_POSITIONS, ALLOWED_DEFENSIVE_PROPS };
