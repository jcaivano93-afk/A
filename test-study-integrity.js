'use strict';

const assert = require('node:assert/strict');
const S = require('./study');

const schedule = {
  g1: { game_id: 'g1', week: 1, season_type: 'REG', gameday: '2026-09-10', home_team: 'AAA', away_team: 'BBB', home_score: 20, away_score: 10 },
  g2: { game_id: 'g2', week: 2, season_type: 'REG', gameday: '2026-09-17', home_team: 'AAA', away_team: 'CCC', home_score: 20, away_score: 10 },
};

const players = S.buildPlayerTendencies({
  stats: [],
  scheduleByGame: schedule,
  cutoffWeek: 2,
  snapsByGame: {
    g1: [{ gsis_id: 'snap-only', week: 1, position: 'WR', team: 'AAA', offense_snaps: 12 }],
  },
});
assert.equal(players['snap-only'].nGames, 1, 'snap record should preserve an appearance');
assert.deepEqual(players['snap-only'].fullGames[0].stats, {}, 'snap-only appearance must not manufacture zero box-score stats');
assert.equal(players['snap-only'].tendencies.receptions, undefined, 'unknown receptions must not become a zero tendency');

const shares = S.buildSnapShareTendency({
  cutoffWeek: 2,
  snapsByGame: {
    g1: [
      { gsis_id: 'known-share', week: 1, offense_pct: 0 },
      { gsis_id: 'unknown-share', week: 1 },
    ],
  },
});
assert.equal(shares['known-share'].weightedMean, 0, 'explicit zero snap share remains a zero');
assert.equal(shares['unknown-share'], undefined, 'missing snap share is excluded, not zero-filled');

const longestPlayers = {
  receiver: {
    position: 'WR', roleChange: false, tendencies: {},
    fullGames: [
      { game_id: 'g1', week: 1, stats: { receptions: 1 } },
      { game_id: 'g2', week: 2, stats: { receptions: 0 } },
    ],
  },
};
S.buildLongestReceptionTendencies({
  players: longestPlayers,
  cutoffWeek: 2,
  pbp: [
    { game_id: 'g1', week: 1, complete_pass: 1, receiver_player_id: 'receiver', receiving_yards: 24 },
  ],
});
assert.equal(longestPlayers.receiver.tendencies.longest_reception.n, 2);
assert.deepEqual(longestPlayers.receiver.tendencies.longest_reception.last5, [24, 0],
  'verified catch and verified zero-reception game should both be represented');

const incompletePbpPlayer = {
  receiver: {
    position: 'WR', roleChange: false, tendencies: {},
    fullGames: [{ game_id: 'g1', week: 1, stats: { receptions: 2 } }],
  },
};
S.buildLongestReceptionTendencies({ players: incompletePbpPlayer, pbp: [], cutoffWeek: 1 });
assert.equal(incompletePbpPlayer.receiver.tendencies.longest_reception, undefined,
  'missing PBP events for a player with receptions must remain unknown');

const rushPlayers = {
  runner: {
    position: 'RB', tendencies: {},
    fullGames: [
      { game_id: 'g1', week: 1, stats: { rush_attempts: 1 } },
      { game_id: 'g2', week: 2, stats: { rush_attempts: 0 } },
    ],
  },
};
S.buildLongestPlayTendencies({
  players: rushPlayers,
  cutoffWeek: 2,
  pbp: [{ game_id: 'g1', week: 1, play_type: 'run', runner_player_id: 'runner', yards_gained: 8 }],
});
assert.deepEqual(rushPlayers.runner.tendencies.longest_rush.last5, [8, 0],
  'verified rush and verified zero-carry game should both be represented');

const ranks = S.buildDefenseRanks({
  scheduleByGame: schedule,
  cutoffWeek: 2,
  stats: [
    { game_id: 'g1', week: 1, team: 'BBB', position: 'DL', stats: {} },
    { game_id: 'g1', week: 1, team: 'BBB', position: 'DL', stats: { sacks: 1 } },
    { game_id: 'g1', week: 1, team: 'AAA', position: 'QB', stats: { passing_yards: 100 } },
    { game_id: 'g2', week: 2, team: 'CCC', position: 'DL', stats: { sacks: 0 } },
    { game_id: 'g2', week: 2, team: 'AAA', position: 'QB', stats: { passing_yards: 100 } },
  ],
});
const sackAllowance = ranks.DL.sacks.AAA;
assert.equal(sackAllowance.n, 1, 'only the explicitly observed defensive sack value belongs in the denominator');
assert.equal(sackAllowance.gameLog[0].allowed, null, 'missing defensive sack stat must remain unknown');
assert.equal(sackAllowance.gameLog[1].allowed, 0, 'explicit zero defensive sacks must remain zero');

console.log('PASS study missing-vs-zero tests');
