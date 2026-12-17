'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDefenseRanks } = require('../study');
const { normalizeStats } = require('../normalize');

function game(week) {
  const game_id = `2026_${String(week).padStart(2, '0')}_AAA_DEF`;
  return { game_id, season: 2026, game_type: 'REG', season_type: 'REG', week,
    gameday: `2026-09-${String(week + 1).padStart(2, '0')}`, away_team: 'AAA', home_team: 'DEF',
    away_score: week === 9 ? null : 14, home_score: week === 9 ? null : 20 };
}
function rb(week, gsis_id, rushing_yards) {
  return { game_id: game(week).game_id, week, team: 'AAA', position: 'RB', gsis_id,
    stats: { rushing_yards, rush_attempts: 10, target_share: 0.2 } };
}

test('defense ranks sum player production per game and preserve missing games in the last-five window', () => {
  const schedules = [1, 2, 4, 5, 6, 7, 8, 9].map(game);
  const scheduleByGame = Object.fromEntries(schedules.map(g => [g.game_id, g]));
  const stats = [
    rb(1, 'rb-a', 55),
    rb(1, 'rb-b', 45),
    rb(2, 'rb-a', 20),
    rb(4, 'rb-a', 40),
    rb(5, 'rb-a', 80),
    // Week 6 is a completed game with missing player-stat data.
    rb(7, 'rb-a', 60),
    rb(8, 'rb-a', 100),
    // Week 9 is upcoming and must be excluded.
  ];
  const ranks = buildDefenseRanks({ stats, scheduleByGame, cutoffWeek: 8 });
  const row = ranks.RB.rushing_yards.DEF;
  assert.equal(row.n, 6);
  assert.equal(row.seasonScheduledN, 7);
  assert.equal(row.allowed, 66.67);
  assert.equal(row.last5N, 4);
  assert.equal(row.last5ScheduledN, 5);
  assert.equal(row.last5Complete, false);
  assert.equal(row.seasonComplete, false);
  assert.equal(row.rank, null);
  assert.equal(row.last5Rank, null);
  assert.equal(row.last5Allowed, 70);
  assert.deepEqual(row.gameLog.map(x => x.week), [1, 2, 4, 5, 6, 7, 8]);
  assert.equal(row.gameLog[0].allowed, 100);
  assert.equal(row.gameLog[4].allowed, null);
  assert.equal(row.gameLog[4].dataStatus, 'missing');
  assert.deepEqual(row.missingGames.map(x => x.week), [6]);
  assert.equal(ranks.RB.rush_attempts.DEF.allowed, 11.67);
  assert.equal(ranks.RB.target_share, undefined);
  assert.equal(ranks.QB.rushing_yards, undefined);
});

test('normalizer maps nflverse source names and preserves zeroes without inventing missing values', () => {
  const [row] = normalizeStats([{
    player_id: 'player-1', game_id: '2026_01_AAA_DEF', week: 1, season: 2026,
    team: 'AAA', position: 'RB', carries: 13, rushing_yards: 72,
    receptions: 3, targets: 4, receiving_yards: 21,
    completions: 0, attempts: 0, sacks_suffered: 0,
  }]);
  assert.equal(row.gsis_id, 'player-1');
  assert.equal(row.stats.rush_attempts, 13);
  assert.equal(row.stats.rushing_yards, 72);
  assert.equal(row.stats.receptions, 3);
  assert.equal(row.stats.targets, 4);
  assert.equal(row.stats.completions, 0);
  assert.equal(row.stats.attempts, 0);
  assert.equal(row.stats.sacks_suffered, 0);
  assert.equal(Object.hasOwn(row.stats, 'passing_yards'), false);
});


test('defensive prop allowance ranks aggregate opposing defenders by game and offense', () => {
  const schedules = [1,2,3,4,5].map(game);
  const scheduleByGame = Object.fromEntries(schedules.map(g => [g.game_id, g]));
  const stats = [];
  for (const week of [1,2,3,4,5]) {
    stats.push(rb(week, `rb-${week}`, 30));
    stats.push({ game_id: game(week).game_id, week, team: 'DEF', position: 'LB', gsis_id: `lb-${week}`,
      stats: { sacks: week % 2, tackles_solo: week + 1, tackles_assists: 1, tackles_combined: week + 2 } });
  }
  const ranks = buildDefenseRanks({ stats, scheduleByGame, cutoffWeek: 5 });
  assert.ok(ranks.LB?.sacks?.AAA, `missing LB sack allowance: ${JSON.stringify(ranks.LB || {})}`);
  const sackAllowance = ranks.LB.sacks.AAA;
  assert.equal(sackAllowance.n, 5);
  assert.equal(sackAllowance.seasonScheduledN, 5);
  assert.equal(sackAllowance.last5Complete, true);
  assert.equal(sackAllowance.allowed, 0.6);
  assert.deepEqual(sackAllowance.gameLog.map(x => x.allowed), [1,0,1,0,1]);
  assert.equal(ranks.LB.tackles_combined, undefined, 'defensive prop research is limited to sacks');
});
