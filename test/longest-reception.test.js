'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLongestReceptionTendencies } = require('../study');
const { PROPS_BY_POS } = require('../picks');

test('longest reception uses the longest completed catch per player appearance', () => {
  const players = {
    receiver: {
      roleChange: false,
      tendencies: {},
      fullGames: [
        { game_id: 'g1', week: 1, stats: { receptions: 2 } },
        { game_id: 'g2', week: 2, stats: { receptions: 1 } },
        { game_id: 'g3', week: 3, stats: { receptions: 2 } },
      ],
    },
  };
  const pbp = [
    { game_id: 'g1', week: 1, complete_pass: 1, receiver_player_id: 'receiver', receiving_yards: 12, yards_gained: 12 },
    { game_id: 'g1', week: 1, complete_pass: 1, receiver_player_id: 'receiver', receiving_yards: 34, yards_gained: 99 },
    { game_id: 'g1', week: 1, complete_pass: 0, receiver_player_id: 'receiver', yards_gained: 99 },
    { game_id: 'g2', week: 2, complete_pass: '1', receiver_player_id: 'receiver', receiving_yards: 7, yards_gained: 7 },
    { game_id: 'g3', week: 3, complete_pass: 1, receiver_player_id: 'other', receiving_yards: 80, yards_gained: 80 },
    { game_id: 'g3', week: 3, complete_pass: 1, receiver_player_id: 'receiver', receiving_yards: -4, yards_gained: -4 },
    { game_id: 'g3', week: 3, complete_pass: 1, receiver_player_id: 'receiver', receiving_yards: -2, yards_gained: -2 },
    { game_id: 'g4', week: 4, complete_pass: 1, receiver_player_id: 'receiver', receiving_yards: 90, yards_gained: 90 },
  ];

  buildLongestReceptionTendencies({ players, pbp, cutoffWeek: 3 });
  const tendency = players.receiver.tendencies.longest_reception;
  assert.deepEqual(tendency.last5, [34, 7, -2]);
  assert.equal(tendency.n, 3);
  assert.equal(tendency.mean, 13);
  assert.equal(tendency.median, 7);
  assert.equal(tendency.high, 34);
  assert.equal(tendency.low, -2);
});

test('longest reception market is enabled only for RB, WR and TE', () => {
  assert.ok(PROPS_BY_POS.RB.includes('longest_reception'));
  assert.ok(PROPS_BY_POS.WR.includes('longest_reception'));
  assert.ok(PROPS_BY_POS.TE.includes('longest_reception'));
  assert.ok(!PROPS_BY_POS.QB.includes('longest_reception'));
});
