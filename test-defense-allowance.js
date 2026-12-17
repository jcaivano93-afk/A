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

console.log('PASS defensive allowance data-integrity tests (1)');
