'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PROPS_BY_POS, normalizePosition } = require('../prop-catalog');
const { normalizeStats, normalizeSnaps } = require('../normalize');
const { buildPlayerTendencies, buildLongestPlayTendencies } = require('../study');
const { gradePick, usualNumber, buildCandidate } = require('../picks');

test('market catalog covers offensive, defensive, kicking and punting positions', () => {
  for (const pos of ['QB','RB','WR','TE','FB','DL','LB','DB','K','P']) {
    assert.ok(Array.isArray(PROPS_BY_POS[pos]) && PROPS_BY_POS[pos].length > 0, pos);
  }
  assert.ok(PROPS_BY_POS.QB.includes('passing_tds'));
  assert.ok(PROPS_BY_POS.LB.includes('tackles_combined'));
  assert.ok(PROPS_BY_POS.DB.includes('defensive_interceptions'));
  assert.ok(PROPS_BY_POS.K.includes('fg_made'));
  assert.ok(PROPS_BY_POS.P.includes('punts'));
});

test('defensive position aliases normalize without changing player identity', () => {
  assert.equal(normalizePosition('DE'), 'DL');
  assert.equal(normalizePosition('OLB'), 'LB');
  assert.equal(normalizePosition('CB'), 'DB');
  const [row] = normalizeStats([{ player_id: 'gsis-def-1', position: 'DE', def_sacks: 2, def_tackles_solo: 5, def_tackle_assists: 3, def_interceptions: 1, def_pass_defended: 4, def_fumbles_forced: 1, def_safeties: 1, def_punt_blocks: 1 }]);
  assert.equal(row.gsis_id, 'gsis-def-1');
  assert.equal(row.position, 'DL');
  assert.equal(row.stats.sacks, 2);
  assert.equal(row.stats.tackles_solo, 5);
  assert.equal(row.stats.tackles_assists, 3);
  assert.equal(row.stats.tackles_combined, 8);
  assert.equal(row.stats.forced_fumbles, 1);
  assert.equal(row.stats.defensive_safeties, 1);
  assert.equal(row.stats.blocked_punts, 1);
  assert.equal(row.stats.defensive_interceptions, 1);
  assert.equal(row.stats.passes_defended, 4);
});

test('defensive and special-teams snap appearances preserve zero-stat games', () => {
  const snaps = normalizeSnaps([
    { gsis_id: 'def-1', position: 'DE', week: 1, def_snaps: 42 },
    { gsis_id: 'k-1', position: 'K', week: 1, st_snaps: 8 },
    { gsis_id: 'p-1', position: 'P', week: 1, st_snaps: 12 },
  ]);
  const study = buildPlayerTendencies({ stats: [], snapsByGame: { game1: snaps }, scheduleByGame: {}, cutoffWeek: 1 });
  assert.equal(study['def-1'].tendencies.sacks.n, 1);
  assert.deepEqual(study['def-1'].tendencies.sacks.last5, [0]);
  assert.equal(study['k-1'].tendencies.fg_made.n, 1);
  assert.equal(study['p-1'].tendencies.punts.n, 1);
});

test('longest pass and longest rush are derived from play-by-play by player and game', () => {
  const players = buildPlayerTendencies({
    stats: [{ gsis_id: 'qb-1', position: 'QB', team: 'AAA', game_id: 'g1', week: 1, stats: { passing_yards: 220 } }],
    snapsByGame: {}, scheduleByGame: {}, cutoffWeek: 1
  });
  buildLongestPlayTendencies({ players, cutoffWeek: 1, pbp: [
    { game_id: 'g1', week: 1, play_type: 'pass', complete_pass: 1, passer_player_id: 'qb-1', yards_gained: 31 },
    { game_id: 'g1', week: 1, play_type: 'pass', complete_pass: 0, passer_player_id: 'qb-1', yards_gained: 0 },
    { game_id: 'g1', week: 1, play_type: 'run', runner_player_id: 'qb-1', yards_gained: 12 },
    { game_id: 'g1', week: 1, play_type: 'run', runner_player_id: 'qb-1', yards_gained: 4 }
  ]});
  assert.deepEqual(players['qb-1'].tendencies.longest_pass.last5, [31]);
  assert.deepEqual(players['qb-1'].tendencies.longest_completion.last5, [31]);
  assert.deepEqual(players['qb-1'].tendencies.longest_rush.last5, [12]);
});

test('grading respects the recommended under side and treats exact lines as pushes', () => {
  const pick = { usualNumber: 25.5, recommendedSide: 'under' };
  assert.equal(gradePick({ pick, actualStat: 20 }).hit, true);
  assert.equal(gradePick({ pick, actualStat: 30 }).hit, false);
  assert.equal(gradePick({ pick, actualStat: 25.5 }).push, true);
});

test('zero medians do not create zero model lines for continuous props', () => {
  assert.equal(usualNumber([0,0,0,0,0], 'receptions'), 0.5);
  assert.equal(usualNumber([0,0,0,0,0], 'receiving_yards'), 0);
});

test('nflverse return and punting fields normalize to player markets', () => {
  const [row] = normalizeStats([{
    player_id: 'returner-1', position: 'WR', pt_att: 4, pt_yards: 180,
    pt_inside_20: 2, pt_touchback: 1, punt_returns: 2, punt_return_yards: 15,
    kickoff_returns: 1, kickoff_return_yards: 28, special_teams_tds: 1
  }]);
  assert.equal(row.stats.punts, 4);
  assert.equal(row.stats.punt_yards, 180);
  assert.equal(row.stats.punt_inside_20, 2);
  assert.equal(row.stats.punt_touchbacks, 1);
  assert.equal(row.stats.return_attempts, 3);
  assert.equal(row.stats.return_yards, 43);
  assert.equal(row.stats.special_teams_tds, 1);
});

test('continuous props with only zero production are not generated at a zero line', () => {
  const tendency = { n: 5, last5: [0,0,0,0,0], weightedMean: 0, mean: 0, last5Mean: 0, trend: 'steady', roleChange: false };
  const studyPlayer = { tendencies: { receiving_yards: tendency }, _study: { defenseRanks: {} } };
  const candidate = buildCandidate({
    player: { position: 'WR', team: 'AAA' }, prop: 'receiving_yards', studyPlayer,
    propTrust: {}, injury: { report: null }, defenseRankByProp: null,
    gameCtx: { homeTeam: 'AAA', awayTeam: 'BBB' }, opponentTeam: 'BBB',
    weights: require('../tuning').DEFAULT_WEIGHTS
  });
  assert.equal(candidate, null);
});
