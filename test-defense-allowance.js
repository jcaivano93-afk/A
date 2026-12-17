'use strict';

const assert = require('node:assert/strict');
const { buildDefenseRanks } = require('./study');

function row(game_id, team, position, stats, week) {
  return { game_id, team, position, week, stats };
}

const schedule = {
  g1: { game_id: 'g1', week: 1, season_type: 'REG', gameday: '2026-09-10', home_team: 'AAA', away_team: 'BBB', home_score: 20, away_score: 10 },
  g2: { game_id: 'g2', week: 2, season_type: 'REG', gameday: '2026-09-17', home_team: 'AAA', away_team: 'CCC', home_score: 20, away_score: 10 },
};

const ranks = buildDefenseRanks({
  scheduleByGame: schedule,
  cutoffWeek: 2,
  stats: [
    row('g1', 'BBB', 'QB', { passing_yards: 200 }, 1),
    row('g1', 'AAA', 'QB', { passing_yards: 150 }, 1),
    // BBB has no WR row in g1. This is missing evidence, not zero WR yards.
    row('g2', 'CCC', 'QB', { passing_yards: 180 }, 2),
    row('g2', 'CCC', 'WR', { receiving_yards: 0 }, 2),
    row('g2', 'AAA', 'QB', { passing_yards: 160 }, 2),
  ],
});

const aaaWr = ranks.WR.receiving_yards.AAA;
assert.ok(aaaWr, 'AAA should have a WR allowance record from its available game');
assert.equal(aaaWr.n, 1, 'missing positional game must not enter the denominator');
assert.equal(aaaWr.seasonScheduledN, 2, 'scheduled completed games remain visible in the denominator');
assert.equal(aaaWr.gameLog[0].game_id, 'g1');
assert.equal(aaaWr.gameLog[0].allowed, null, 'missing WR data must remain null, not become zero');
assert.equal(aaaWr.gameLog[0].dataStatus, 'missing');
assert.equal(aaaWr.gameLog[1].game_id, 'g2');
assert.equal(aaaWr.gameLog[1].allowed, 0, 'an explicit zero-production WR row must remain a verified zero');
assert.equal(aaaWr.gameLog[1].dataStatus, 'verified');
assert.equal(aaaWr.seasonComplete, false, 'incomplete source coverage must not be labeled complete');


const epaSchedule = {
  e1: { game_id: 'e1', week: 1, season_type: 'REG', gameday: '2026-09-10', home_team: 'AAA', away_team: 'BBB', home_score: 20, away_score: 10 },
  e2: { game_id: 'e2', week: 2, season_type: 'REG', gameday: '2026-09-17', home_team: 'AAA', away_team: 'CCC', home_score: 20, away_score: 10 },
  e3: { game_id: 'e3', week: 3, season_type: 'REG', gameday: '2026-09-24', home_team: 'AAA', away_team: 'DDD', home_score: 20, away_score: 10 },
  e4: { game_id: 'e4', week: 4, season_type: 'REG', gameday: '2026-10-01', home_team: 'AAA', away_team: 'EEE', home_score: 20, away_score: 10 },
};
const epaRanks = buildDefenseRanks({
  scheduleByGame: epaSchedule,
  cutoffWeek: 4,
  stats: [
    { ...row('e1', 'BBB', 'QB', { passing_epa: 2, rushing_epa: 1 }, 1), gsis_id: 'qb1' },
    { ...row('e1', 'AAA', 'QB', { passing_epa: 0, rushing_epa: 0 }, 1), gsis_id: 'qbA1' },
    { ...row('e2', 'CCC', 'QB', { passing_yards: 210, passing_epa: 3 }, 2), gsis_id: 'qb2' },
    { ...row('e2', 'AAA', 'QB', { passing_epa: 0 }, 2), gsis_id: 'qbA2' },
    { ...row('e3', 'DDD', 'QB', { passing_yards: 180 }, 3), gsis_id: 'qb3' },
    { ...row('e3', 'AAA', 'QB', { passing_epa: 0 }, 3), gsis_id: 'qbA3' },
    { ...row('e4', 'EEE', 'QB', { passing_yards: 140 }, 4), gsis_id: 'qb4' },
    { ...row('e4', 'AAA', 'QB', { passing_epa: 0 }, 4), gsis_id: 'qbA4' },
  ],
  pbp: [
    { game_id: 'e1', week: 1, play_type: 'pass', posteam: 'BBB', passer_player_id: 'qb1' },
    { game_id: 'e1', week: 1, play_type: 'run', posteam: 'BBB', rusher_player_id: 'qb1' },
    { game_id: 'e2', week: 2, play_type: 'pass', posteam: 'CCC', passer_player_id: 'qb2' },
    { game_id: 'e3', week: 3, play_type: 'pass', posteam: 'DDD', passer_player_id: 'qb3' },
  ],
});
const aaaQbRush = epaRanks.QB.rushing_epa.AAA.gameLog;
assert.equal(aaaQbRush[1].allowed, 0, 'no QB rush or kneel events is a verified zero rushing EPA allowance');
assert.equal(aaaQbRush[1].dataStatus, 'verified_zero_opportunity');
assert.equal(aaaQbRush[1].opportunityCount, 0);
const aaaQbPass = epaRanks.QB.passing_epa.AAA.gameLog;
assert.equal(aaaQbPass[2].allowed, null, 'a pass event with missing passer EPA must remain unknown');
assert.equal(aaaQbPass[2].dataStatus, 'missing_source_stat_for_opportunity');
assert.equal(aaaQbPass[2].opportunityCount, 1);
const aaaQbPassNoPbp = epaRanks.QB.passing_epa.AAA.gameLog[3];
assert.equal(aaaQbPassNoPbp.allowed, null, 'a game without PBP coverage must not be treated as a zero');
assert.equal(aaaQbPassNoPbp.dataStatus, 'missing_pbp_game');

console.log('PASS defensive allowance and EPA opportunity integrity tests (2)');
