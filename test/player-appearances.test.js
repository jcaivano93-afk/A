'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPlayerTendencies, buildLongestReceptionTendencies } = require('../study');

test('offensive-snap-only appearances remain visible without invented zero production', () => {
  const stats = [
    { gsis_id: 'wr-1', game_id: 'g1', week: 1, team: 'AAA', position: 'WR',
      stats: { receiving_yards: 25, receptions: 1, targets: 2, rush_rec_yards: 25 } },
    { gsis_id: 'wr-1', game_id: 'g3', week: 3, team: 'AAA', position: 'WR',
      stats: { receiving_yards: 10, receptions: 1, targets: 1, rush_rec_yards: 10 } },
  ];
  const snapsByGame = {
    g1: [{ gsis_id: 'wr-1', game_id: 'g1', week: 1, team: 'AAA', position: 'WR', offense_snaps: 30, offense_pct: 0.8 }],
    g2: [
      { gsis_id: 'wr-1', game_id: 'g2', week: 2, team: 'AAA', position: 'WR', offense_snaps: 12, offense_pct: 0.3 },
      { gsis_id: 'wr-special', game_id: 'g2', week: 2, team: 'AAA', position: 'WR', offense_snaps: 0, offense_pct: 0, st_snaps: 8 },
    ],
    g3: [{ gsis_id: 'wr-1', game_id: 'g3', week: 3, team: 'AAA', position: 'WR', offense_snaps: 28, offense_pct: 0.7 }],
  };
  const scheduleByGame = Object.fromEntries([1, 2, 3].map(week => {
    const game_id = `g${week}`;
    return [game_id, { game_id, week, home_team: 'BBB', away_team: 'AAA' }];
  }));

  const players = buildPlayerTendencies({ stats, snapsByGame, scheduleByGame, cutoffWeek: 3 });
  assert.deepEqual(players['wr-1'].fullGames.map(g => g.week), [1, 2, 3]);
  assert.equal(players['wr-1'].fullGames[1].appearanceSource, 'snaps_only_stats_unknown');
  assert.deepEqual(players['wr-1'].fullGames[1].stats, {});
  assert.deepEqual(players['wr-1'].tendencies.receiving_yards.last5, [25, null, 10]);
  assert.equal(players['wr-1'].tendencies.receiving_yards.last5N, 2);
  assert.equal(players['wr-special'], undefined);

  buildLongestReceptionTendencies({
    players,
    pbp: [
      { game_id: 'g1', week: 1, complete_pass: 1, receiver_player_id: 'wr-1', receiving_yards: 25 },
      { game_id: 'g3', week: 3, complete_pass: 1, receiver_player_id: 'wr-1', receiving_yards: 10 },
    ],
    cutoffWeek: 3,
  });
  assert.deepEqual(players['wr-1'].tendencies.longest_reception.last5, [25, null, 10]);
  assert.equal(players['wr-1'].tendencies.longest_reception.n, 2);
});
