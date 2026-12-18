'use strict';
const assert = require('node:assert/strict');
const { discoverRoleOpportunities } = require('./role-discovery');

const kickoffIso = '2026-12-20T18:00:00.000Z';
const scheduleByGame = {}, snapsByGame = {};
for (let week = 1; week <= 6; week++) {
  const gameId = 'g' + week;
  scheduleByGame[gameId] = { kickoff_iso: '2026-12-' + String(week + 1).padStart(2,'0') + 'T18:00:00.000Z' };
  snapsByGame[gameId] = [{
    gsis_id: 'backup-rb', week, position: 'RB',
    offense_snaps: week <= 3 ? 12 : 28, offense_pct: week <= 3 ? 0.20 : 0.55,
  }];
}
scheduleByGame.future = { kickoff_iso: '2026-12-21T18:00:00.000Z' };
snapsByGame.future = [{ gsis_id: 'backup-rb', week: 17, position: 'RB', offense_snaps: 70, offense_pct: 0.99 }];

const roster = [
  { gsis_id: 'starter-rb', full_name: 'Starter RB', team: 'AAA', position: 'RB', depth_rank: 1 },
  { gsis_id: 'backup-rb', full_name: 'Backup RB', team: 'AAA', position: 'RB', depth_rank: 2 },
  { gsis_id: 'new-starter-wr', full_name: 'New Starter WR', team: 'BBB', position: 'WR', depth_rank: 1 },
  { gsis_id: 'slot-wr', full_name: 'Slot WR', team: 'BBB', position: 'WR', depth_rank: 3 },
];
const studyPlayers = {
  'backup-rb': { fullGames: [{ week: 5 }, { week: 6 }] },
  'new-starter-wr': { fullGames: [] },
  'slot-wr': { fullGames: [
    { game_id: 'a', stats: { targets: 2, receptions: 1, receiving_yards: 12 } },
    { game_id: 'b', stats: { targets: 3, receptions: 2, receiving_yards: 18 } },
    { game_id: 'c', stats: { targets: 2, receptions: 1, receiving_yards: 10 } },
    { game_id: 'd', stats: { targets: 4, receptions: 2, receiving_yards: 20 } },
    { game_id: 'e', stats: { targets: 5, receptions: 3, receiving_yards: 30 } },
    { game_id: 'f', stats: { targets: 5, receptions: 3, receiving_yards: 25 } },
  ] },
};
const injuriesByPlayer = {
  'starter-rb': { status: 'out', playable: false },
  'backup-rb': { status: 'unknown', playable: null },
  'new-starter-wr': { status: 'available', playable: true },
  'slot-wr': { status: 'available', playable: true },
};
const watchlist = discoverRoleOpportunities({ roster, studyPlayers, snapsByGame, scheduleByGame, injuriesByPlayer, kickoffIso });
const backup = watchlist.find(row => row.gsis_id === 'backup-rb');
assert.ok(backup, 'backup with an unavailable first-string player is discovered');
assert.ok(backup.reasons.some(reason => reason.code === 'replacement_opportunity'));
assert.ok(backup.reasons.some(reason => reason.code === 'rising_snap_share'));
assert.equal(backup.availabilityHold, true, 'role discovery must not clear unknown availability');
assert.equal(backup.researchOnly, true, 'watchlist entries are research leads, not picks');
assert.equal(backup.recentSnapShare, 0.55, 'future snaps must be excluded');
const emergingStarter = watchlist.find(row => row.gsis_id === 'new-starter-wr');
assert.ok(emergingStarter, 'first-string player with a thin history is still discoverable');
assert.equal(emergingStarter.availabilityHold, false);
assert.equal(watchlist.some(row => row.gsis_id === 'starter-rb'), false, 'out players are not surfaced as replacement candidates');

const slot = watchlist.find(row => row.gsis_id === 'slot-wr');
assert.ok(slot, 'a depth player with a modest but repeatable workload increase is discovered');
assert.ok(slot.reasons.some(reason => reason.code === 'rising_targets'));
assert.ok(slot.reasons.some(reason => reason.code === 'rising_receptions'));
assert.equal(slot.workloadSignals.signals.find(signal => signal.stat === 'targets').priorMean, 2.33);
assert.equal(slot.workloadSignals.signals.find(signal => signal.stat === 'targets').recentMean, 4.67);
assert.equal(slot.workloadSignals.illustrativeAddedReceivingYardsPerGame, 11.7,
  'added yards are translated from extra targets at the player own historical yards per target, not treated as a forecast');
console.log('PASS emerging role discovery, incremental workload, modest-volume increases, and cutoff tests');
