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
assert.deepEqual(longestPlayers.receiver.tendencies.longest_reception.fullGameValues, [24, 0, null],
  'season-long longest-reception observations must align to every player appearance and preserve unknown games');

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
assert.deepEqual(rushPlayers.runner.tendencies.longest_rush.last5, [8, null, null],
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


const sameWeekSchedule = {
  early: { game_id: 'early', week: 15, kickoff_iso: '2026-12-10T18:00:00.000Z' },
  late: { game_id: 'late', week: 15, kickoff_iso: '2026-12-13T18:00:00.000Z' },
};
const sameWeekPlayer = S.buildPlayerTendencies({
  stats: [
    { gsis_id: 'ordered', game_id: 'late', week: 15, position: 'WR', team: 'AAA', stats: { receiving_yards: 90 } },
    { gsis_id: 'ordered', game_id: 'early', week: 15, position: 'WR', team: 'BBB', stats: { receiving_yards: 40 } },
  ],
  scheduleByGame: sameWeekSchedule, cutoffWeek: 15, snapsByGame: {},
});
assert.deepEqual(sameWeekPlayer.ordered.fullGames.map(g => g.game_id), ['early', 'late'],
  'player history order must use kickoff time, not week number alone');
assert.equal(sameWeekPlayer.ordered.team, 'AAA', 'the latest known team must be taken from the latest eligible game');
const sameWeekShares = S.buildSnapShareTendency({
  cutoffWeek: 15, scheduleByGame: sameWeekSchedule,
  snapsByGame: {
    late: [{ gsis_id: 'ordered', week: 15, offense_pct: 0.9 }],
    early: [{ gsis_id: 'ordered', week: 15, offense_pct: 0.4 }],
  },
});
assert.deepEqual(sameWeekShares.ordered.last5, [0.4, 0.9],
  'snap history order must use kickoff time when a player has multiple same-week appearances');

const targetSchedule = {
  priorThu: { game_id: 'priorThu', week: 15, season_type: 'REG', kickoff_iso: '2026-12-10T18:00:00.000Z', home_team: 'AAA', away_team: 'BBB', home_score: 20, away_score: 10 },
  targetSun: { game_id: 'targetSun', week: 15, season_type: 'REG', kickoff_iso: '2026-12-13T18:00:00.000Z', home_team: 'CCC', away_team: 'DDD', home_score: null, away_score: null },
  laterSun: { game_id: 'laterSun', week: 15, season_type: 'REG', kickoff_iso: '2026-12-13T21:00:00.000Z', home_team: 'EEE', away_team: 'FFF', home_score: 17, away_score: 14 },
  futureMon: { game_id: 'futureMon', week: 16, season_type: 'REG', kickoff_iso: '2026-12-14T18:00:00.000Z', home_team: 'GGG', away_team: 'HHH', home_score: 21, away_score: 7 },
  unfinished: { game_id: 'unfinished', week: 15, season_type: 'REG', kickoff_iso: '2026-12-12T18:00:00.000Z', home_team: 'III', away_team: 'JJJ', home_score: null, away_score: null },
  sameTime: { game_id: 'sameTime', week: 15, season_type: 'REG', kickoff_iso: '2026-12-13T18:00:00.000Z', home_team: 'MMM', away_team: 'NNN', home_score: 7, away_score: 3 },
  noTime: { game_id: 'noTime', week: 15, season_type: 'REG', gameday: '2026-12-11', home_team: 'KKK', away_team: 'LLL', home_score: 10, away_score: 7 },
};
const targetBuilt = S.buildTargetGameStudy({
  targetGame: targetSchedule.targetSun, scheduleByGame: targetSchedule,
  stats: [
    { gsis_id: 'wr', game_id: 'priorThu', week: 15, team: 'AAA', position: 'WR', stats: { receiving_yards: 75 } },
    { gsis_id: 'wr', game_id: 'laterSun', week: 15, team: 'EEE', position: 'WR', stats: { receiving_yards: 120 } },
  ],
  snapsByGame: { priorThu: [{ gsis_id: 'wr', week: 15, position: 'WR', offense_snaps: 40, offense_pct: 0.8 }],
    laterSun: [{ gsis_id: 'wr', week: 15, position: 'WR', offense_snaps: 50, offense_pct: 1 }] },
  pbp: [
    { game_id: 'priorThu', week: 15, play_type: 'pass', complete_pass: 1, receiver_player_id: 'wr', receiving_yards: 75 },
    { game_id: 'laterSun', week: 15, play_type: 'pass', complete_pass: 1, receiver_player_id: 'wr', receiving_yards: 120 },
  ],
  playersPos: { wr: 'WR' },
});
assert.deepEqual(targetBuilt.eligibleGameIds, ['priorThu'],
  'a completed Thursday game may inform Sunday, but later, unfinished, undated and future-week games must not');
assert.deepEqual(targetBuilt.study.players.wr.fullGames.map(g => g.game_id), ['priorThu']);
assert.deepEqual(Object.keys(targetBuilt.snapsByGame), ['priorThu'], 'snap history must use the same eligible game set');
assert.deepEqual(targetBuilt.pbp.map(p => p.game_id), ['priorThu'], 'play-by-play history must use the same eligible game set');
assert.deepEqual(Object.keys(targetBuilt.scheduleByGame), ['priorThu'], 'defensive schedule history must use the same eligible game set');
assert.equal(targetBuilt.study.players.wr.tendencies.snap_share.last5[0], 0.8);
assert.equal(targetBuilt.study.pregameCutoff.targetKickoffIso, '2026-12-13T18:00:00.000Z');
assert.deepEqual(targetBuilt.study.pregameCutoff.excludedSameWeekFutureGames, ['laterSun', 'sameTime']);

const holdoutSchedule = {
  week10: { game_id: 'week10', week: 10, season_type: 'REG', kickoff_iso: '2026-11-08T18:00:00.000Z', home_team: 'AAA', away_team: 'BBB', home_score: 20, away_score: 10 },
  week11Earlier: { game_id: 'week11Earlier', week: 11, season_type: 'REG', kickoff_iso: '2026-11-12T18:00:00.000Z', home_team: 'CCC', away_team: 'DDD', home_score: 20, away_score: 10 },
  week12Earlier: { game_id: 'week12Earlier', week: 12, season_type: 'REG', kickoff_iso: '2026-11-19T18:00:00.000Z', home_team: 'GGG', away_team: 'HHH', home_score: 17, away_score: 14 },
  holdoutTarget: { game_id: 'holdoutTarget', week: 12, season_type: 'REG', kickoff_iso: '2026-11-22T18:00:00.000Z', home_team: 'EEE', away_team: 'FFF', home_score: null, away_score: null },
};
const holdoutBuilt = S.buildTargetGameStudy({
  targetGame: holdoutSchedule.holdoutTarget, scheduleByGame: holdoutSchedule,
  stats: [{ gsis_id: 'wr', game_id: 'week10', week: 10, team: 'AAA', position: 'WR', stats: { receiving_yards: 40 } },
    { gsis_id: 'wr', game_id: 'week11Earlier', week: 11, team: 'CCC', position: 'WR', stats: { receiving_yards: 90 } },
    { gsis_id: 'wr', game_id: 'week12Earlier', week: 12, team: 'GGG', position: 'WR', stats: { receiving_yards: 110 } }],
  snapsByGame: {}, pbp: [], playersPos: {},
});
assert.deepEqual(holdoutBuilt.eligibleGameIds, ['week10'],
  'Weeks 11–14 must retain the fixed Week 10 holdout cutoff even when earlier same-week games are complete');
assert.equal(holdoutBuilt.study.pregameCutoff.holdoutApplied, true);
assert.equal(holdoutBuilt.study.cutoffWeek, 10);
assert.throws(() => S.selectPregameGames({ targetGame: { game_id: 'missing-kickoff', week: 15 }, scheduleByGame: targetSchedule }), /no valid kickoff timestamp/,
  'a target without an exact kickoff must fail closed instead of guessing a cutoff');


console.log('PASS study missing-vs-zero and target-cutoff tests');
