'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPregameBettingUniverse } = require('./betting-universe');

const kickoffIso = '2026-12-20T18:00:00.000Z';
const scheduleByGame = {
  prior: { kickoff_iso: '2026-12-13T18:00:00.000Z', home_team: 'AAA', away_team: 'BBB' },
  target: { kickoff_iso: kickoffIso, home_team: 'AAA', away_team: 'BBB' },
  future: { kickoff_iso: '2026-12-27T18:00:00.000Z', home_team: 'AAA', away_team: 'BBB' },
};
const roster = [
  { gsis_id: 'qb-a1', full_name: 'AAA Starter QB', team: 'AAA', position: 'QB', depth_rank: 1 },
  { gsis_id: 'qb-a2', full_name: 'AAA Backup QB', team: 'AAA', position: 'QB', depth_rank: 2 },
  { gsis_id: 'qb-b1', full_name: 'BBB Starter QB', team: 'BBB', position: 'QB', depth_rank: 1 },
  { gsis_id: 'rb-a1', team: 'AAA', position: 'RB', depth_rank: 1 },
  { gsis_id: 'rb-a2', team: 'AAA', position: 'RB', depth_rank: 2 },
  { gsis_id: 'wr-b1', team: 'BBB', position: 'WR', depth_rank: 2 },
  { gsis_id: 'te-b1', team: 'BBB', position: 'TE', depth_rank: 2 },
  { gsis_id: 'lb-a1', team: 'AAA', position: 'LB', depth_rank: 1 },
  { gsis_id: 'de-b1', team: 'BBB', position: 'DL', depth_rank: 1 },
  { gsis_id: 'k-a1', team: 'AAA', position: 'K', depth_rank: 1 },
  { gsis_id: 'ol-a1', team: 'AAA', position: 'OL', depth_rank: 1 },
];
const snapsByGame = {
  prior: [
    { gsis_id: 'rb-a1', team: 'AAA', offense_snaps: 40, defense_snaps: 0 },
    { gsis_id: 'wr-b1', team: 'BBB', offense_snaps: 35, defense_snaps: 0 },
    { gsis_id: 'te-b1', team: 'BBB', offense_snaps: 22, defense_snaps: 0 },
    { gsis_id: 'lb-a1', team: 'AAA', offense_snaps: 0, defense_snaps: 55 },
    { gsis_id: 'de-b1', team: 'BBB', offense_snaps: 0, defense_snaps: 38 },
  ],
  future: [{ gsis_id: 'rb-a2', team: 'AAA', offense_snaps: 65, defense_snaps: 0 }],
};
const result = buildPregameBettingUniverse({ roster, snapsByGame, scheduleByGame, kickoffIso });
const ids = result.players.map(player => player.gsis_id);
assert.deepEqual(result.quarterbacks.map(player => player.gsis_id).sort(), ['qb-a1', 'qb-b1'],
  'exactly one identified starting QB per team is included');
assert.ok(ids.includes('rb-a1'), 'RB with prior offensive snaps is included');
assert.ok(ids.includes('wr-b1'), 'WR with prior offensive snaps is included');
assert.ok(ids.includes('te-b1'), 'TE with prior offensive snaps is included');
assert.equal(ids.includes('rb-a2'), false, 'future target-ineligible snaps cannot create a pregame role');
assert.equal(ids.includes('qb-a2'), false, 'backup QB is not included while a starter is identified');
assert.equal(ids.includes('ol-a1'), false, 'offensive linemen are not in the prop research universe');
assert.equal(result.defensiveSackResearch.length, 2, 'defenders with prior defensive snaps are separated as sack-market watchlist');
assert.ok(result.defensiveSackResearch.every(player => player.marketStatus === 'not_verified_requires_sportsbook_listing'));
assert.equal(result.kickerFieldGoalResearch.length, 1, 'starting kicker is separated for field-goal market review');
assert.equal(result.summary.marketAvailabilityVerified, false, 'NFL participation data cannot assert sportsbook market availability');
const backupStarts = buildPregameBettingUniverse({
  roster, snapsByGame, scheduleByGame, kickoffIso,
  availabilityForPlayer: player => player.gsis_id === 'qb-a1' ? { status: 'out' } : { status: 'available' },
});
assert.ok(backupStarts.quarterbacks.some(player => player.gsis_id === 'qb-a2'),
  'the next QB is selected when the listed starter is confirmed out');
assert.equal(backupStarts.quarterbacks.filter(player => player.team === 'AAA').length, 1,
  'a team never contributes more than one starting QB');
console.log('PASS position-aware betting universe, QB replacement, pregame cutoff, and market-watch separation');
