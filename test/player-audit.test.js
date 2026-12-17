'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { auditPlayer, verificationPriority } = require('../player-audit');
const G = require('../gaps');

test('returning player with a short recent sample is held for individual verification, not silently discarded', () => {
  const id = 'returning-wr';
  const audit = auditPlayer({
    player: { gsis_id: id, full_name: 'Example Receiver', position: 'WR', team: 'AAA' },
    studyPlayer: { position: 'WR', fullGames: [
      { week: 1, team: 'AAA' }, { week: 2, team: 'AAA' }, { week: 3, team: 'AAA' },
      { week: 4, team: 'AAA' }, { week: 7, team: 'AAA' },
    ] },
    snapsByGame: {
      g7: [{ gsis_id: id, week: 7, team: 'AAA', offense_snaps: 20, snap_share: 0.35 }],
      g8: [{ gsis_id: id, week: 8, team: 'AAA', offense_snaps: 0, snap_share: 0 }],
      g9: [{ gsis_id: id, week: 9, team: 'AAA', offense_snaps: 0, snap_share: 0 }],
    },
    rosterHistory: [{ gsis_id: id, week: 11, team: 'AAA' }],
    injuriesRows: [], rosterRows: [], week: 11, depthRank: 3,
  });
  assert.equal(audit.status, 'needs_individual_verification');
  assert.equal(audit.reviewRequired, true);
  assert.ok(audit.flags.some(f => f.code === 'return_after_absence'));
  assert.ok(audit.searchQueries.some(q => q.includes('Example Receiver')));
  assert.equal(audit.decision, 'hold_from_final_picks_until_verified');
});

test('low snap share and depth rank trigger verification rather than automatic exclusion', () => {
  const id = 'steady-wr';
  const fullGames = [1, 2, 3, 4, 5].map(week => ({ week, team: 'AAA' }));
  const snapsByGame = Object.fromEntries(fullGames.map(g => ['g' + g.week, [
    { gsis_id: id, week: g.week, team: 'AAA', offense_snaps: 10, snap_share: 0.3 },
  ]]));
  const audit = auditPlayer({
    player: { gsis_id: id, full_name: 'Steady Receiver', position: 'WR', team: 'AAA' },
    studyPlayer: { position: 'WR', fullGames }, snapsByGame,
    rosterHistory: [{ gsis_id: id, week: 6, team: 'AAA' }],
    injuriesRows: [{ gsis_id: id, season: 2026, week: 6, report_status: 'Available', date_modified: '2026-12-20T15:00:00.000Z' }], rosterRows: [], week: 6, depthRank: 4, kickoffIso: '2026-12-20T18:00:00.000Z',
  });
  assert.equal(audit.reviewRequired, false, 'verified availability is not blocked by research-quality warnings');
  assert.equal(audit.needsIndividualReview, true, 'research warnings remain visible for review');
  assert.ok(audit.researchFlags.some(f => f.code === 'low_recent_snap_share'));
  assert.ok(audit.flags.some(f => f.code === 'depth_chart_change_or_depth'));
});

test('confirmed out status remains a hard exclusion', () => {
  const id = 'out-wr';
  const audit = auditPlayer({
    player: { gsis_id: id, full_name: 'Out Receiver', position: 'WR', team: 'AAA' },
    studyPlayer: { position: 'WR', fullGames: [{ week: 5, team: 'AAA' }, { week: 6, team: 'AAA' }, { week: 7, team: 'AAA' }] },
    snapsByGame: {}, rosterHistory: [{ gsis_id: id, week: 8, team: 'AAA' }],
    injuriesRows: [{ gsis_id: id, season: 2026, week: 8, report_status: 'Out', date_modified: '2026-12-20T15:00:00.000Z' }],
    rosterRows: [], week: 8, kickoffIso: '2026-12-20T18:00:00.000Z',
  });
  assert.equal(audit.hardOut, true);
  assert.equal(audit.decision, 'exclude');
});

test('sample size, snap share and depth rank no longer independently reject a player', () => {
  assert.deepEqual(G.eligible({
    injury: { playable: true, status: 'available' }, gamesPlayed: 1, snapShare: 0.1, depthRank: 6, team: 'AAA', week: 10,
  }), { ok: true, reason: 'eligible_pending_player_audit' });
});

test('a bye week alone does not trigger a return-from-absence hold', () => {
  const id = 'bye-wr';
  const audit = auditPlayer({
    player: { gsis_id: id, full_name: 'Bye Receiver', position: 'WR', team: 'AAA' },
    studyPlayer: { position: 'WR', fullGames: [1, 2, 3, 4, 5].map(week => ({ week, team: 'AAA' })) },
    snapsByGame: {}, rosterHistory: [{ gsis_id: id, week: 7, team: 'AAA' }],
    injuriesRows: [], rosterRows: [], week: 7, kickoffIso: '2026-12-20T18:00:00.000Z', scheduleByGame: {
      g6: { game_id: 'g6', week: 6, home_team: 'BBB', away_team: 'CCC', game_type: 'REG' },
    },
  });
  assert.equal(audit.flags.some(f => f.code === 'return_after_absence'), false);
  assert.equal(audit.reviewRequired, true, 'unknown medical status remains held even when the absence is explained by a bye');
});


test('future weekly roster team changes cannot contaminate a historical pregame audit', () => {
  const id = 'historical-wr';
  const audit = auditPlayer({
    player: { gsis_id: id, full_name: 'Historical Receiver', position: 'WR', team: 'AAA' },
    studyPlayer: { position: 'WR', fullGames: [1,2,3,4].map(week => ({ week, team: 'AAA' })) },
    snapsByGame: {}, rosterHistory: [
      { gsis_id: id, week: 3, team: 'AAA' },
      { gsis_id: id, week: 8, team: 'BBB' },
    ],
    injuriesRows: [], rosterRows: [], week: 5, kickoffIso: '2026-10-01T18:00:00.000Z',
  });
  assert.equal(audit.flags.some(flag => flag.code === 'team_change'), false);
});

test('a missed scheduled team game triggers individual verification', () => {
  const id = 'missed-wr';
  const audit = auditPlayer({
    player: { gsis_id: id, full_name: 'Missed Receiver', position: 'WR', team: 'AAA' },
    studyPlayer: { position: 'WR', fullGames: [1, 2, 3, 4, 5].map(week => ({ week, team: 'AAA' })) },
    snapsByGame: {}, rosterHistory: [{ gsis_id: id, week: 7, team: 'AAA' }],
    injuriesRows: [], rosterRows: [], week: 7, scheduleByGame: {
      g6: { game_id: 'g6', week: 6, home_team: 'AAA', away_team: 'BBB', game_type: 'REG' },
    },
  });
  assert.ok(audit.flags.some(f => f.code === 'return_after_absence'));
  assert.equal(audit.reviewRequired, true);
});

test('returning and newly rostered players outrank ordinary low-snap depth-chart flags for search', () => {
  const returnAudit = { gsis_id: 'new-player', flags: [
    { code: 'short_history', severity: 'review' },
    { code: 'return_after_absence', severity: 'review' },
  ] };
  const benchAudit = { gsis_id: 'bench-player', flags: [
    { code: 'low_recent_snap_share', severity: 'review' },
    { code: 'depth_chart_change_or_depth', severity: 'review' },
  ] };
  assert.ok(verificationPriority(returnAudit) > verificationPriority(benchAudit));
});

test('official game-day inactive designation is a hard exclusion', () => {
  const injury = G.reconcileInjury({
    injuriesRows: [],
    rosterRows: [{ gsis_id: 'inactive-player', season: 2026, week: 16, status: 'Inactive' }],
    gsisId: 'inactive-player', week: 16, kickoffIso: '2026-12-20T18:00:00.000Z',
  });
  assert.equal(injury.playable, null);
  assert.equal(injury.status, 'unknown',
    'weekly roster status is not treated as the official game-day inactive list');
});

test('explicit available designation clears the medical hold while preserving research cautions', () => {
  const id = 'available-wr';
  const audit = auditPlayer({ player: { gsis_id: id, full_name: 'Available Receiver', position: 'WR', team: 'AAA' },
    studyPlayer: { position: 'WR', fullGames: [{ week: 4, team: 'AAA' }] },
    injuriesRows: [{ gsis_id: id, season: 2026, week: 5, report_status: 'Available', date_modified: '2026-12-20T15:00:00.000Z' }],
    rosterRows: [], week: 5, kickoffIso: '2026-12-20T18:00:00.000Z' });
  assert.equal(audit.injury.status, 'available');
  assert.equal(audit.availabilityHold, false);
  assert.equal(audit.reviewRequired, false);
  assert.ok(audit.researchFlags.some(flag => flag.code === 'short_history'));
  assert.equal(audit.decision, 'eligible_for_candidate_generation_with_research_cautions');
});
