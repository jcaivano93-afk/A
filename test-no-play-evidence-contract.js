'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./study');
const { actualValueForProp } = require('./historical-replay-current-scope');
const { buildMarketValueSourceAudit } = require('./market-source-audit');

const pbp = [{
  game_id: 'missing-no-play', week: 1, play_type: 'run', rush_attempt: 1,
  two_point_attempt: 0, rusher_player_id: 'rb', yards_gained: 12,
}];

test('raw longest-rush observation is retained but explicitly unverified', () => {
  const players = { rb: { position: 'RB', tendencies: {}, fullGames: [
    { game_id: 'missing-no-play', week: 1, stats: { rush_attempts: 1 } },
  ] } };
  S.buildLongestPlayTendencies({ players, cutoffWeek: 1, pbp });
  const tendency = players.rb.tendencies.longest_rush;
  assert.equal(tendency.n, 1, 'raw research observation remains visible');
  assert.equal(tendency.mean, 12, 'raw research yards remain unchanged');
  assert.equal(tendency.verifiedN, 0, 'unknown no_play cannot count as verified');
  assert.equal(tendency.unverifiedNoPlayN, 1, 'unknown no_play is explicitly counted');
  assert.deepEqual(tendency.verifiedLast5, [], 'unverified observation is absent from verified recent series');
});

test('historical longest-rush grading is unknown when no_play status is missing', () => {
  assert.equal(actualValueForProp({
    prop: 'longest_rush', playerId: 'rb',
    statRow: { game_id: 'missing-no-play', stats: { rush_attempts: 1 } },
    pbpRows: pbp,
  }), null);
});

test('source audit separates count reconciliation from full rush verification', () => {
  const audit = buildMarketValueSourceAudit({
    stats: [{ gsis_id: 'rb', game_id: 'missing-no-play', week: 1, position: 'RB',
      stats: { rush_attempts: 1 } }],
    pbp,
  });
  assert.equal(audit.playByPlay.longest_rush.reconciled, 1,
    'count reconciliation remains a separate diagnostic');
  assert.equal(audit.playByPlay.longest_rush.fullyVerified, 0,
    'count reconciliation must not be labeled fully verified');
  assert.equal(audit.playByPlay.longest_rush.unverifiedNoPlayStatus, 1,
    'audit identifies rush rows with unknown no_play status');
});

test('explicit no_play zero is valid and explicit no_play one is excluded', () => {
  const players = { rb: { position: 'RB', tendencies: {}, fullGames: [
    { game_id: 'valid', week: 1, stats: { rush_attempts: 1 } },
    { game_id: 'void', week: 1, stats: { rush_attempts: 0 } },
  ] } };
  S.buildLongestPlayTendencies({ players, cutoffWeek: 1, pbp: [
    { game_id: 'valid', week: 1, play_type: 'run', rush_attempt: 1, no_play: 0,
      rusher_player_id: 'rb', yards_gained: 8 },
    { game_id: 'void', week: 1, play_type: 'run', rush_attempt: 1, no_play: 1,
      rusher_player_id: 'rb', yards_gained: 99 },
  ] });
  assert.equal(players.rb.tendencies.longest_rush.n, 1);
  assert.equal(players.rb.tendencies.longest_rush.mean, 8);
});
