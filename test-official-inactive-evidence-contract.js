'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('./gaps');

function reconcile(input) {
  assert.equal(typeof G.reconcileOfficialInactiveReport, 'function',
    'official inactive evidence contract must be implemented as a separately testable function');
  return G.reconcileOfficialInactiveReport(input);
}

const kickoffIso = '2026-12-20T18:00:00.000Z';
const baseReport = {
  source: 'official_league_inactive_report',
  sourceUrl: 'https://example.invalid/official-inactives',
  gameId: 'game-1',
  team: 'TB',
  publishedAt: '2026-12-20T16:00:00.000Z',
  fetchedAt: '2026-12-20T16:05:00.000Z',
  complete: true,
  players: [{ athleteId: 'espn-10', name: 'Example Player', status: 'inactive' }],
};
const game = { gameId: 'game-1', team: 'TB', kickoffIso };
const player = { athleteId: 'espn-10', name: 'Example Player', team: 'TB' };

test('explicit official inactive listing is a confirmed game-level out status', () => {
  const result = reconcile({ report: baseReport, game, player });
  assert.equal(result.status, 'out');
  assert.equal(result.evidenceStatus, 'verified_official_inactive');
  assert.equal(result.matchedBy, 'athlete_id');
});

test('omission means active only when official report is complete, fresh, pre-kickoff and game-matched', () => {
  const report = { ...baseReport, players: [] };
  const result = reconcile({ report, game, player });
  assert.equal(result.status, 'active');
  assert.equal(result.evidenceStatus, 'verified_official_not_listed');
});

test('partial or explicitly incomplete report cannot promote an omitted player to active', () => {
  const report = { ...baseReport, complete: false, players: [] };
  const result = reconcile({ report, game, player });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'incomplete_report');
});

test('missing completeness metadata is unknown rather than assumed complete', () => {
  const { complete, ...report } = { ...baseReport, players: [] };
  const result = reconcile({ report, game, player });
  assert.equal(result.status, 'unknown');
});

test('post-kickoff or stale report cannot establish pregame active status', () => {
  const postKickoff = { ...baseReport, players: [],
    publishedAt: '2026-12-20T18:00:00.000Z' };
  const result = reconcile({ report: postKickoff, game, player });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'not_pregame_evidence');
});

test('report for a different game or team cannot be applied to the player', () => {
  for (const report of [
    { ...baseReport, gameId: 'game-2' },
    { ...baseReport, team: 'NO' },
  ]) {
    const result = reconcile({ report, game, player });
    assert.equal(result.status, 'unknown');
    assert.equal(result.evidenceStatus, 'scope_mismatch');
  }
});

test('ambiguous name match without a unique athlete ID requires review', () => {
  const report = { ...baseReport, players: [
    { name: 'Example Player', status: 'inactive' },
    { name: 'Example Player', status: 'inactive' },
  ] };
  const result = reconcile({ report, game, player: { name: 'Example Player', team: 'TB' } });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reviewRequired, true);
  assert.equal(result.evidenceStatus, 'ambiguous_player_match');
});

test('official active omission cannot silently erase a conflicting primary injury out status', () => {
  const report = { ...baseReport, players: [] };
  const result = reconcile({ report, game, player,
    primaryAvailability: { status: 'out', source: 'primary_injury_adjudication' } });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reviewRequired, true);
  assert.equal(result.evidenceStatus, 'source_conflict');
  assert.equal(result.conflicts.length, 1);
});

test('explicit inactive status takes precedence over an otherwise active injury designation', () => {
  const result = reconcile({ report: baseReport, game, player,
    primaryAvailability: { status: 'active', source: 'primary_injury_adjudication' } });
  assert.equal(result.status, 'out');
  assert.equal(result.evidenceStatus, 'verified_official_inactive');
  assert.equal(result.reviewRequired, true);
});

test('invalid or missing timestamps fail closed and preserve source provenance', () => {
  for (const report of [
    { ...baseReport, players: [], publishedAt: 'not-a-date' },
    { ...baseReport, players: [], publishedAt: null },
  ]) {
    const result = reconcile({ report, game, player });
    assert.equal(result.status, 'unknown');
    assert.equal(result.evidenceStatus, 'invalid_source_timestamp');
  }
});
