'use strict';
const assert = require('node:assert/strict');
const { buildMarketValueSourceAudit } = require('./market-source-audit');
const S = require('./study');
const P = require('./picks');
const { actualValueForProp } = require('./historical-replay-current-scope');
const { validateSchema, REQUIRED_FIELDS, PBP_FIELDS } = require('./fetch-data');

const players = {
  qb: { position: 'QB', tendencies: {}, fullGames: [
    { game_id: 'g1', week: 1, stats: { rush_attempts: 1, completions: 1 } },
    { game_id: 'g2', week: 2, stats: { rush_attempts: 0, completions: 0 } },
  ] },
};
S.buildLongestPlayTendencies({ players, cutoffWeek: 2, pbp: [
  { game_id: 'g1', week: 1, rusher_player_id: 'qb', play_type: 'run', rush_attempt: 1, yards_gained: 8 },
  // Explicit zero must override the broad play_type fallback.
  { game_id: 'g1', week: 1, rusher_player_id: 'qb', play_type: 'run', rush_attempt: 0, yards_gained: 99 },
] });
assert.equal(players.qb.tendencies.longest_rush.n, 2);
assert.deepEqual(players.qb.tendencies.longest_rush.last5, [8, 0]);

const passPlayers = { qb: { position: 'QB', tendencies: {}, fullGames: [
  { game_id: 'g1', week: 1, stats: { completions: 2 } },
] } };
S.buildLongestPlayTendencies({ players: passPlayers, cutoffWeek: 1, pbp: [
  { game_id: 'g1', week: 1, passer_player_id: 'qb', complete_pass: 1, yards_gained: 10 },
  { game_id: 'g1', week: 1, passer_player_id: 'qb', complete_pass: 1, yards_gained: null },
] });
assert.equal(passPlayers.qb.tendencies.longest_pass, undefined,
  'a missing completion yardage must not produce a partial longest-pass value');

const actual = actualValueForProp({ prop: 'longest_rush', playerId: 'qb',
  statRow: { game_id: 'g1', stats: { rush_attempts: 1 } },
  pbpRows: [
    { game_id: 'g1', rusher_player_id: 'qb', play_type: 'run', rush_attempt: 1, no_play: 0, yards_gained: 8 },
    { game_id: 'g1', rusher_player_id: 'qb', play_type: 'run', rush_attempt: 0, yards_gained: 99 },
  ] });
assert.equal(actual, 8, 'grading must use explicit rush_attempt when available');

const sourceAudit = buildMarketValueSourceAudit({
  stats: [
    { gsis_id: 'qb', game_id: 'g1', week: 1, position: 'QB', stats: {
      rush_attempts: 1, completions: 1, rushing_yards: 8, receiving_yards: 0, rush_rec_yards: 8,
    } },
    { gsis_id: 'def', game_id: 'g1', week: 1, position: 'DL', def_sacks: 1, stats: { sacks: 1 } },
    { gsis_id: 'k', game_id: 'g1', week: 1, position: 'K', fg_made: 2, fg_att: 3, stats: { fg_made: 2, fg_attempts: 3 } },
  ],
  pbp: [
    { game_id: 'g1', rusher_player_id: 'qb', rush_attempt: 1, no_play: 0, play_type: 'run', yards_gained: 8 },
    { game_id: 'g1', passer_player_id: 'qb', complete_pass: 1, yards_gained: 10 },
  ],
});
assert.equal(sourceAudit.playByPlay.longest_rush.reconciled, 1);
assert.equal(sourceAudit.rushAttemptDiagnostics.rowsWithRushAttemptField, 1);
assert.equal(sourceAudit.rushAttemptDiagnostics.officialRushAttemptPlays, 1);
assert.equal(sourceAudit.playByPlay.longest_rush.legacyPlayTypeFallbackRows, 0);
assert.equal(sourceAudit.playByPlay.longest_pass.reconciled, 1);
assert.equal(sourceAudit.boxScore.sacks.exactMatches, 1);
assert.equal(sourceAudit.boxScore.fg_made.exactMatches, 1);
assert.equal(sourceAudit.boxScore.fg_attempts.exactMatches, 1);
assert.equal(sourceAudit.boxScore.rush_rec_yards.exactMatches, 1);

const mismatch = buildMarketValueSourceAudit({
  stats: [{ gsis_id: 'qb', game_id: 'g1', week: 1, position: 'QB', stats: { rush_attempts: 2 } }],
  pbp: [{ game_id: 'g1', play_id: 'rush-1', rusher_player_id: 'qb', rush_attempt: 1,
    no_play: 0, play_type: 'run', yards_gained: 5 }],
});
assert.equal(mismatch.playByPlay.longest_rush.countMismatch, 1);
assert.equal(mismatch.samples[0].plays.length, 1);
assert.equal(mismatch.samples[0].plays[0].playId, 'rush-1');
assert.equal(mismatch.samples[0].plays[0].rushAttempt, 1);
assert.equal(mismatch.samples[0].plays[0].noPlay, 0);
console.log('PASS market source reconciliation tests');

const kneelPlayers = { qb: { position: 'QB', tendencies: {}, fullGames: [
  { game_id: 'kneel', week: 1, stats: { rush_attempts: 2 } },
] } };
S.buildLongestPlayTendencies({ players: kneelPlayers, cutoffWeek: 1, pbp: [
  { game_id: 'kneel', week: 1, play_type: 'qb_kneel', qb_kneel: 1,
    rush_attempt: 1, passer_player_id: 'qb', yards_gained: -1 },
  { game_id: 'kneel', week: 1, play_type: 'run', rush_attempt: 1,
    rusher_player_id: 'qb', yards_gained: 7 },
  { game_id: 'kneel', week: 1, play_type: 'run', rush_attempt: 1,
    no_play: 1, rusher_player_id: 'qb', yards_gained: 99 },
] });
assert.equal(kneelPlayers.qb.tendencies.longest_rush.n, 1);
assert.equal(kneelPlayers.qb.tendencies.longest_rush.last5[0], 7,
  'kneels reconcile official carry counts but a no-play rush must not affect longest rush');

const kneelActual = actualValueForProp({ prop: 'longest_rush', playerId: 'qb',
  statRow: { game_id: 'kneel', stats: { rush_attempts: 2 } },
  pbpRows: [
    { game_id: 'kneel', play_type: 'qb_kneel', qb_kneel: 1, rush_attempt: 1,
      passer_player_id: 'qb', yards_gained: -1 },
    { game_id: 'kneel', play_type: 'run', rush_attempt: 1, rusher_player_id: 'qb',
      yards_gained: 7 },
    { game_id: 'kneel', play_type: 'run', rush_attempt: 1, no_play: 1,
      rusher_player_id: 'qb', yards_gained: 99 },
  ] });
assert.equal(kneelActual, 7);

const kneelSourceAudit = buildMarketValueSourceAudit({ stats: [
  { gsis_id: 'qb', game_id: 'kneel', week: 1, position: 'QB', stats: { rush_attempts: 1 } },
], pbp: [
  { game_id: 'kneel', play_type: 'qb_kneel', qb_kneel: 1, rush_attempt: 1,
    passer_player_id: 'qb', yards_gained: -1 },
  { game_id: 'kneel', play_type: 'run', rush_attempt: 1, no_play: 1,
    rusher_player_id: 'rb', yards_gained: 99 },
] });
assert.equal(kneelSourceAudit.playByPlay.longest_rush.reconciled, 1,
  'a passer-only kneel must reconcile to the quarterback carry count');
assert.equal(kneelSourceAudit.rushAttemptDiagnostics.qbKneelRows, 1);
assert.equal(kneelSourceAudit.rushAttemptDiagnostics.qbKneelsWithPasserIdOnly, 1);
assert.equal(kneelSourceAudit.rushAttemptDiagnostics.noPlayRushAttemptRows, 1);

const pbpWithoutNoPlay = Object.fromEntries(REQUIRED_FIELDS.pbp
  .filter(field => field !== 'no_play').map(field => [field, '']));
assert.doesNotThrow(() => validateSchema('pbp', [pbpWithoutNoPlay]),
  'no_play must be optional when the 2026 provider omits it');
const pbpWithoutTwoPointFlag = Object.fromEntries(REQUIRED_FIELDS.pbp
  .filter(field => field !== 'two_point_attempt').map(field => [field, '']));
assert.throws(() => validateSchema('pbp', [pbpWithoutTwoPointFlag]), /two_point_attempt/,
  'two_point_attempt must be present to reconcile official carry counts');
const noPlayUnavailableAudit = buildMarketValueSourceAudit({ stats: [], pbp: [
  { game_id: 'g1', rusher_player_id: 'rb', rush_attempt: 1, play_type: 'run', yards_gained: 5 },
] });
assert.equal(noPlayUnavailableAudit.rushAttemptDiagnostics.noPlayFieldAvailable, false);
assert.equal(noPlayUnavailableAudit.rushAttemptDiagnostics.noPlayRushAttemptRows, null);
assert.equal(noPlayUnavailableAudit.rushAttemptDiagnostics.rushAttemptRowsWithUnknownNoPlayStatus, 1);

assert.ok(PBP_FIELDS.includes('two_point_attempt'),
  'compact PBP must retain the two-point attempt indicator');

const twoPointPlayers = { qb: { position: 'QB', tendencies: {}, fullGames: [
  { game_id: 'two-point', week: 1, stats: { rush_attempts: 1 } },
] } };
const twoPointPbp = [
  { game_id: 'two-point', week: 1, play_type: 'run', rush_attempt: 1,
    two_point_attempt: 1, rusher_player_id: 'qb', yards_gained: 2 },
  { game_id: 'two-point', week: 1, play_type: 'run', rush_attempt: 1,
    two_point_attempt: 0, rusher_player_id: 'qb', yards_gained: 7 },
];
S.buildLongestPlayTendencies({ players: twoPointPlayers, cutoffWeek: 1, pbp: twoPointPbp });
assert.equal(twoPointPlayers.qb.tendencies.longest_rush.n, 1);
assert.deepEqual(twoPointPlayers.qb.tendencies.longest_rush.last5, [7],
  'two-point conversion rushes are tracked separately from official carries');

const twoPointActual = actualValueForProp({ prop: 'longest_rush', playerId: 'qb',
  statRow: { game_id: 'two-point', stats: { rush_attempts: 1 } }, pbpRows: twoPointPbp });
assert.equal(twoPointActual, 7);

const twoPointAudit = buildMarketValueSourceAudit({ stats: [
  { gsis_id: 'qb', game_id: 'two-point', week: 1, position: 'QB', stats: { rush_attempts: 1 } },
], pbp: twoPointPbp });
assert.equal(twoPointAudit.playByPlay.longest_rush.reconciled, 1);
assert.equal(twoPointAudit.rushAttemptDiagnostics.twoPointAttemptFieldAvailable, true);
assert.equal(twoPointAudit.rushAttemptDiagnostics.twoPointAttemptRows, 1);
assert.equal(twoPointAudit.rushAttemptDiagnostics.rushAttemptTwoPointRows, 1);

// Missing no_play remains visible as a raw research observation, but it is
// explicitly unverified and cannot count toward candidate eligibility.
const missingNoPlayPbp = [{
  game_id: 'missing-no-play', week: 1, play_type: 'run', rush_attempt: 1,
  two_point_attempt: 0, rusher_player_id: 'rb', yards_gained: 12,
}];
const missingNoPlayPlayers = { rb: { position: 'RB', tendencies: {}, fullGames: [
  { game_id: 'missing-no-play', week: 1, stats: { rush_attempts: 1 } },
] } };
S.buildLongestPlayTendencies({ players: missingNoPlayPlayers, cutoffWeek: 1, pbp: missingNoPlayPbp });
const missingNoPlayTendency = missingNoPlayPlayers.rb.tendencies.longest_rush;
assert.equal(missingNoPlayTendency.n, 1,
  'raw count-matched rush observation must remain available for research');
assert.equal(missingNoPlayTendency.mean, 12,
  'raw research distribution must preserve the observed rush yards');
assert.equal(missingNoPlayTendency.verifiedN, 0,
  'a rush with unknown no_play status must not enter verified tendency evidence');
assert.equal(missingNoPlayTendency.unverifiedNoPlayN, 1,
  'the tendency must expose the count of rush observations with unknown no_play status');
assert.deepEqual(missingNoPlayTendency.verifiedLast5, [],
  'unverified rushes must not enter the verified recent-game series');

const candidateFromUnverifiedRushOnly = P.buildCandidate({
  player: { id: 'rb', position: 'RB', team: 'AAA' },
  prop: 'longest_rush',
  studyPlayer: { tendencies: { longest_rush: {
    n: 4, verifiedN: 0, last5: [12, 9, 8, 7], verifiedLast5: [],
    mean: 9, weightedMean: 9, last5Mean: 9, trend: 'unknown', roleChange: false,
  } }, recentGames: [] },
  propTrust: {}, injury: null, gameCtx: {}, opponentTeam: 'BBB',
});
assert.equal(candidateFromUnverifiedRushOnly, null,
  'candidate selection must fail closed when apparent longest-rush observations are unverified');

assert.equal(actualValueForProp({ prop: 'longest_rush', playerId: 'rb',
  statRow: { game_id: 'missing-no-play', stats: { rush_attempts: 1 } },
  pbpRows: missingNoPlayPbp }), null,
  'historical grading must leave longest rush unknown when no_play status is unavailable');

const missingNoPlaySourceAudit = buildMarketValueSourceAudit({
  stats: [{ gsis_id: 'rb', game_id: 'missing-no-play', week: 1, position: 'RB',
    stats: { rush_attempts: 1 } }],
  pbp: missingNoPlayPbp,
});
assert.equal(missingNoPlaySourceAudit.playByPlay.longest_rush.reconciled, 1,
  'box-score count reconciliation may be retained as a separate diagnostic');
assert.equal(missingNoPlaySourceAudit.playByPlay.longest_rush.fullyVerified, 0,
  'count reconciliation must not be mislabeled as full verification');
assert.equal(missingNoPlaySourceAudit.playByPlay.longest_rush.unverifiedNoPlayStatus, 1,
  'the source audit must identify rush rows whose no_play status is unknown');
