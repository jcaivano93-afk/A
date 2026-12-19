'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./study');
const { actualValueForProp } = require('./historical-replay-current-scope');

function tendencyFor({ plays, rushAttempts, playerId = 'rb', position = 'RB', gameId = 'g1' }) {
  const players = { [playerId]: { position, tendencies: {}, fullGames: [
    { game_id: gameId, week: 1, stats: { rush_attempts: rushAttempts } },
  ] } };
  S.buildLongestPlayTendencies({ players, cutoffWeek: 1, pbp: plays });
  return players[playerId].tendencies.longest_rush || null;
}

test('legacy play_type fallback is retained only when rush_attempt is absent or empty', () => {
  for (const rushAttempt of [undefined, '']) {
    const play = { game_id: 'g1', week: 1, play_type: 'run', no_play: 0,
      rusher_player_id: 'rb', yards_gained: 7 };
    if (rushAttempt !== undefined) play.rush_attempt = rushAttempt;
    const tendency = tendencyFor({ plays: [play], rushAttempts: 1 });
    assert.equal(tendency?.verifiedN, 1);
    assert.deepEqual(tendency?.verifiedLast5, [7]);
  }
});

test('malformed-but-present rush_attempt never falls through to play_type fallback', () => {
  for (const rushAttempt of ['yes', 'not-a-number', 2, false]) {
    const tendency = tendencyFor({ plays: [{
      game_id: 'g1', week: 1, play_type: 'run', rush_attempt: rushAttempt,
      no_play: 0, rusher_player_id: 'rb', yards_gained: 40,
    }], rushAttempts: 1 });
    assert.equal(tendency, null, `malformed rush_attempt ${String(rushAttempt)} must not be accepted`);
  }
});

test('malformed no_play status remains raw but cannot be verified or historically graded', () => {
  const play = { game_id: 'g1', week: 1, play_type: 'run', rush_attempt: 1,
    no_play: 'unknown', rusher_player_id: 'rb', yards_gained: 11 };
  const tendency = tendencyFor({ plays: [play], rushAttempts: 1 });
  assert.equal(tendency?.n, 1);
  assert.equal(tendency?.mean, 11);
  assert.equal(tendency?.verifiedN, 0);
  assert.equal(tendency?.unverifiedNoPlayN, 1);
  assert.equal(actualValueForProp({ prop: 'longest_rush', playerId: 'rb',
    statRow: { game_id: 'g1', stats: { rush_attempts: 1 } }, pbpRows: [play] }), null);
});

test('mixed explicit and unknown no_play rows make the whole player-game unverified', () => {
  const plays = [
    { game_id: 'g1', week: 1, play_type: 'run', rush_attempt: 1, no_play: 0,
      rusher_player_id: 'rb', yards_gained: 4 },
    { game_id: 'g1', week: 1, play_type: 'run', rush_attempt: 1,
      rusher_player_id: 'rb', yards_gained: 15 },
  ];
  const tendency = tendencyFor({ plays, rushAttempts: 2 });
  assert.equal(tendency?.n, 1);
  assert.equal(tendency?.mean, 15);
  assert.equal(tendency?.verifiedN, 0);
  assert.equal(tendency?.unverifiedNoPlayN, 1);
  assert.equal(actualValueForProp({ prop: 'longest_rush', playerId: 'rb',
    statRow: { game_id: 'g1', stats: { rush_attempts: 2 } }, pbpRows: plays }), null);
});

test('QB kneel attribution is preserved while two-point attempts stay outside official carries', () => {
  const plays = [
    { game_id: 'g1', week: 1, play_type: 'qb_kneel', qb_kneel: 1,
      passer_player_id: 'qb', no_play: 0, yards_gained: -1 },
    { game_id: 'g1', week: 1, play_type: 'run', rush_attempt: 1,
      two_point_attempt: 1, no_play: 0, rusher_player_id: 'qb', yards_gained: 2 },
  ];
  assert.equal(actualValueForProp({ prop: 'longest_rush', playerId: 'qb',
    statRow: { game_id: 'g1', stats: { rush_attempts: 1 } }, pbpRows: plays }), -1);
});
