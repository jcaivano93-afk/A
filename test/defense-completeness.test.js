'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDefenseRanks } = require('../study');

test('incomplete defensive samples are visible but are not ranked', () => {
  const scheduleByGame = {};
  const stats = [];
  for (let week = 1; week <= 6; week++) {
    const game_id = `2026_${String(week).padStart(2, '0')}_AAA_DEF`;
    scheduleByGame[game_id] = { game_id, week, season_type: 'REG', game_type: 'REG',
      gameday: `2026-09-${String(week + 1).padStart(2, '0')}`,
      away_team: 'AAA', home_team: 'DEF', away_score: 14, home_score: 20 };
    if (week !== 6) stats.push({ game_id, week, team: 'AAA', position: 'RB',
      stats: { rushing_yards: week * 10 } });
  }
  const defense = buildDefenseRanks({ stats, scheduleByGame, cutoffWeek: 6 }).RB.rushing_yards.DEF;
  assert.equal(defense.seasonScheduledN, 6);
  assert.equal(defense.n, 5);
  assert.equal(defense.seasonComplete, false);
  assert.equal(defense.rank, null);
  assert.equal(defense.last5ScheduledN, 5);
  assert.equal(defense.last5N, 4);
  assert.equal(defense.last5Complete, false);
  assert.equal(defense.last5Rank, null);
});
