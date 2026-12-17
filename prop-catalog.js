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

// This is the active recommendation scope, not the broader research catalog.
// Keep it limited to yardage/reception markets the project has approved.
// TDs, QB counting stats, attempts, combined-yardage, longest-pass/rush,
// defensive and kicking markets remain research-only.
const ACTIVE_RESEARCH_PROPS_BY_POS = {
  QB: ['passing_yards','rushing_yards'],
  RB: ['rushing_yards','receiving_yards','longest_reception'],
  FB: ['rushing_yards','receiving_yards','longest_reception'],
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

// Defensive player markets are intentionally limited to sacks. This guard
// applies to research/catalog handling; defensive markets are not active picks.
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
  const p = String(position || '').toUpperCase().trim();
  // nflverse weekly rosters use broad groups (OL/DL/LB/DB), while
  // timestamped depth charts use slot-level abbreviations.
  if (['LT','LG','C','RG','RT','OT','OG','T','G','OL'].includes(p)) return 'OL';
  if (['DE','DT','NT','EDGE','ED','LDE','RDE','LDT','RDT'].includes(p)) return 'DL';
  if (['ILB','OLB','MLB','LOLB','ROLB','RILB','LILB','WLB','SLB'].includes(p)) return 'LB';
  if (['CB','LCB','RCB','S','FS','SS','DB','NB'].includes(p)) return 'DB';
  if (p === 'PK') return 'K';
  if (p === 'FB') return 'FB';
  return p;
}

module.exports = { PROPS_BY_POS, ACTIVE_RESEARCH_PROPS_BY_POS, COUNT_PROPS, normalizePosition, isAllowedPropForPosition, isAllowedActiveResearchPropForPosition, isExcludedPlayer, DEFENSIVE_POSITIONS, ALLOWED_DEFENSIVE_PROPS };
