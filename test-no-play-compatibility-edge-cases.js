'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./study');
const { actualValueForProp } = require('./historical-replay-current-scope');
const { buildMarketValueSourceAudit } = require('./market-source-audit');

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


function auditRush({ plays, rushAttempts, playerId = 'rb', position = 'RB', gameId = 'g1' }) {
  return buildMarketValueSourceAudit({
    stats: [{ gsis_id: playerId, game_id: gameId, week: 1, position,
      stats: { rush_attempts: rushAttempts } }],
    pbp: plays,
  }).playByPlay.longest_rush;
}

test('legacy fallback and malformed-present rush_attempt reconcile consistently in source audit', () => {
  const legacy = { game_id: 'g1', week: 1, play_type: 'run', no_play: 0,
    rusher_player_id: 'rb', yards_gained: 7 };
  for (const rushAttempt of [undefined, '']) {
    const compatible = { ...legacy };
    if (rushAttempt !== undefined) compatible.rush_attempt = rushAttempt;
    assert.equal(actualValueForProp({ prop: 'longest_rush', playerId: 'rb',
      statRow: { game_id: 'g1', stats: { rush_attempts: 1 } }, pbpRows: [compatible] }), 7,
      'historical grading must retain absent/empty-flag legacy fallback');
    const legacyAudit = auditRush({ plays: [compatible], rushAttempts: 1 });
    assert.equal(legacyAudit.reconciled, 1);
    assert.equal(legacyAudit.fullyVerified, 1);
    assert.equal(legacyAudit.legacyPlayTypeFallbackRows, 1);
  }

  for (const rushAttempt of ['yes', 'not-a-number', 2, false]) {
    const malformed = { ...legacy, rush_attempt: rushAttempt };
    const audit = auditRush({ plays: [malformed], rushAttempts: 1 });
    assert.equal(actualValueForProp({ prop: 'longest_rush', playerId: 'rb',
      statRow: { game_id: 'g1', stats: { rush_attempts: 1 } }, pbpRows: [malformed] }), null,
      `historical grading must not use fallback for malformed-present rush_attempt ${String(rushAttempt)}`);
    assert.equal(audit.reconciled, 0,
      `source audit must not use legacy fallback for malformed-present rush_attempt ${String(rushAttempt)}`);
    assert.equal(audit.countMismatch, 1);
  }
});

test('QB kneel attribution and two-point exclusion agree across research, grading, and source audit', () => {
  const plays = [
    { game_id: 'g1', week: 1, play_type: 'qb_kneel', qb_kneel: 1,
      passer_player_id: 'qb', no_play: 0, yards_gained: -1 },
    { game_id: 'g1', week: 1, play_type: 'run', rush_attempt: 1,
      two_point_attempt: 1, no_play: 0, rusher_player_id: 'qb', yards_gained: 2 },
  ];
  const tendency = tendencyFor({ plays, rushAttempts: 1, playerId: 'qb', position: 'QB' });
  assert.equal(tendency?.verifiedN, 1);
  assert.deepEqual(tendency?.verifiedLast5, [-1]);
  assert.equal(actualValueForProp({ prop: 'longest_rush', playerId: 'qb',
    statRow: { game_id: 'g1', stats: { rush_attempts: 1 } }, pbpRows: plays }), -1);
  const audit = auditRush({ plays, rushAttempts: 1, playerId: 'qb', position: 'QB' });
  assert.equal(audit.reconciled, 1);
  assert.equal(audit.fullyVerified, 1);
  assert.equal(audit.countMismatch, 0);
});

test('source audit flags unknown no_play status instead of marking the row fully verified', () => {
  for (const noPlay of [undefined, null, '', ' ', 'unknown', false, true]) {
    const play = { game_id: 'g1', week: 1, play_type: 'run', rush_attempt: 1,
      rusher_player_id: 'rb', yards_gained: 11 };
    if (noPlay !== undefined) play.no_play = noPlay;
    const audit = auditRush({ plays: [play], rushAttempts: 1 });
    assert.equal(audit.reconciled, 1, 'count reconciliation remains separately visible');
    assert.equal(audit.fullyVerified, 0, `unknown no_play ${String(noPlay)} cannot be fully verified`);
    assert.equal(audit.unverifiedNoPlayStatus, 1);
  }
});
