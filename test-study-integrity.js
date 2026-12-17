'use strict';

const assert = require('node:assert/strict');
const S = require('./study');
const { normalizeSnaps } = require('./normalize');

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

const crossedSnaps = normalizeSnaps([
  { pfr_player_id: 'PfrWR', week: 1, position: 'WR', team: 'AAA', offense_snaps: 12, offense_pct: 0.5 },
], [{ gsis_id: 'canonical-wr', pfr_id: 'PfrWR' }]);
const crossedStudy = S.buildPlayerTendencies({
  stats: [], scheduleByGame: schedule, cutoffWeek: 1, snapsByGame: { g1: crossedSnaps },
});
assert.equal(crossedStudy['canonical-wr'].nGames, 1,
  'a PFR snap ID must resolve to the canonical player history');
assert.equal(crossedStudy['canonical-wr'].fullGames[0].appearanceSource, 'snaps_only_stats_unknown');
assert.deepEqual(crossedStudy['canonical-wr'].fullGames[0].stats, {});

const partialPlayer = S.buildPlayerTendencies({
  stats: [
    { gsis_id: 'partial', game_id: 'g1', week: 1, team: 'AAA', position: 'WR', stats: { receiving_yards: 10 } },
    { gsis_id: 'partial', game_id: 'g2', week: 2, team: 'AAA', position: 'WR', stats: {} },
  ],
  scheduleByGame: schedule,
  cutoffWeek: 2,
  snapsByGame: {},
});
assert.deepEqual(partialPlayer.partial.tendencies.receiving_yards.last5, [10, null],
  'last-five history must preserve the unknown second appearance rather than backfill it');
assert.equal(partialPlayer.partial.tendencies.receiving_yards.last5N, 1);
assert.equal(partialPlayer.partial.tendencies.receiving_yards.last5AppearanceN, 2);
assert.equal(partialPlayer.partial.tendencies.receiving_yards.last5Complete, false);

const shares = S.buildSnapShareTendency({
  cutoffWeek: 2,
  snapsByGame: {
    g1: [
      { gsis_id: 'known-share', week: 1, offense_pct: 0 },
      { gsis_id: 'unknown-share', week: 1 },
    ],
    g2: [{ gsis_id: 'known-share', week: 2 }],
  },
});
assert.equal(shares['known-share'].weightedMean, 0, 'explicit zero snap share remains a zero');
assert.equal(shares['unknown-share'], undefined, 'missing snap share is excluded, not zero-filled');
assert.deepEqual(shares['known-share'].last5, [0, null],
  'snap-share history must retain an unknown snap record in its actual window');
assert.equal(shares['known-share'].last5N, 1);
assert.equal(shares['known-share'].last5AppearanceN, 2);
assert.equal(shares['known-share'].recentMean, null,
  'incomplete recent snap-share observations must not create a role estimate');

const longestPlayers = {
  receiver: {
    position: 'WR', roleChange: false, tendencies: {},
    fullGames: [
      { game_id: 'g1', week: 1, stats: { receptions: 1 } },
      { game_id: 'g2', week: 2, stats: { receptions: 0 } },
      { game_id: 'g3', week: 3, stats: { receptions: 2 } },
    ],
  },
};
S.buildLongestReceptionTendencies({
  players: longestPlayers,
  cutoffWeek: 3,
  pbp: [
    { game_id: 'g1', week: 1, complete_pass: 1, receiver_player_id: 'receiver', receiving_yards: 24 },
  ],
});
assert.equal(longestPlayers.receiver.tendencies.longest_reception.n, 2);
assert.deepEqual(longestPlayers.receiver.tendencies.longest_reception.last5, [24, 0, null],
  'last-five appearance window must retain a missing PBP result as null');
assert.equal(longestPlayers.receiver.tendencies.longest_reception.last5N, 2);
assert.equal(longestPlayers.receiver.tendencies.longest_reception.last5Complete, false);

const incompletePbpPlayer = {
  receiver: {
    position: 'WR', roleChange: false, tendencies: {},
    fullGames: [{ game_id: 'g1', week: 1, stats: { receptions: 2 } }],
  },
};
S.buildLongestReceptionTendencies({ players: incompletePbpPlayer, pbp: [], cutoffWeek: 1 });
assert.equal(incompletePbpPlayer.receiver.tendencies.longest_reception, undefined,
  'missing PBP events for a player with receptions must remain unknown');

// A completed catch with missing yardage must still count toward reconciliation.
// It cannot be silently dropped and turn a positive catch count into an apparent zero.
const missingCatchYardsPlayer = {
  receiver: {
    position: 'WR', roleChange: false, tendencies: {},
    fullGames: [{ game_id: 'g1', week: 1, stats: { receptions: 0 } }],
  },
};
S.buildLongestReceptionTendencies({
  players: missingCatchYardsPlayer,
  cutoffWeek: 1,
  pbp: [{ game_id: 'g1', week: 1, complete_pass: 1, receiver_player_id: 'receiver', receiving_yards: null }],
});
assert.equal(missingCatchYardsPlayer.receiver.tendencies.longest_reception, undefined,
  'a completed catch with missing yards must not be discarded to manufacture a verified zero');

const rushPlayers = {
  runner: {
    position: 'RB', tendencies: {},
    fullGames: [
      { game_id: 'g1', week: 1, stats: { rush_attempts: 1 } },
      { game_id: 'g2', week: 2, stats: { rush_attempts: 0 } },
      { game_id: 'g3', week: 3, stats: { rush_attempts: 1 } },
    ],
  },
};
S.buildLongestPlayTendencies({
  players: rushPlayers,
  cutoffWeek: 3,
  pbp: [{ game_id: 'g1', week: 1, play_type: 'run', runner_player_id: 'runner', yards_gained: 8 }],
});
assert.deepEqual(rushPlayers.runner.tendencies.longest_rush.last5, [8, 0, null],
  'longest-rush history must not invent a zero when a play is missing');
assert.equal(rushPlayers.runner.tendencies.longest_rush.last5Complete, false);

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
