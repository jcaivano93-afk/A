'use strict';
const assert = require('node:assert/strict');
const { discoverRoleOpportunities } = require('./role-discovery');

const kickoffIso = '2026-12-20T18:00:00.000Z';
const scheduleByGame = {};
const snapsByGame = {};
for (let week = 1; week <= 6; week++) {
  const gameId = `g${week}`;
  scheduleByGame[gameId] = { kickoff_iso: `2026-12-${String(week + 1).padStart(2,'0')}T18:00:00.000Z` };
  snapsByGame[gameId] = [{
    gsis_id: 'backup-rb', week, position: 'RB',
    offense_snaps: week <= 3 ? 12 : 28,
    offense_pct: week <= 3 ? 0.20 : 0.55,
  }];
}
// This post-target-game snap must never leak into discovery.
scheduleByGame.future = { kickoff_iso: '2026-12-21T18:00:00.000Z' };
snapsByGame.future = [{ gsis_id: 'backup-rb', week: 17, position: 'RB', offense_snaps: 70, offense_pct: 0.99 }];

const roster = [
  { gsis_id: 'starter-rb', full_name: 'Starter RB', team: 'AAA', position: 'RB', depth_rank: 1 },
  { gsis_id: 'backup-rb', full_name: 'Backup RB', team: 'AAA', position: 'RB', depth_rank: 2 },
  { gsis_id: 'new-starter-wr', full_name: 'New Starter WR', team: 'BBB', position: 'WR', depth_rank: 1 },
];
const studyPlayers = {
  'backup-rb': { fullGames: [{ week: 5 }, { week: 6 }] },
  'new-starter-wr': { fullGames: [] },
};
const injuriesByPlayer = {
  'starter-rb': { status: 'out', playable: false },
  'backup-rb': { status: 'unknown', playable: null },
  'new-starter-wr': { status: 'available', playable: true },
};
const watchlist = discoverRoleOpportunities({
  roster, studyPlayers, snapsByGame, scheduleByGame, injuriesByPlayer, kickoffIso,
});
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
assert.equal(watchlist.some(row => row.gsis_id === 'starter-rb'), false,
  'out players are not surfaced as replacement candidates themselves');

console.log('PASS emerging role discovery, backup replacement, limited-history, and cutoff tests');
