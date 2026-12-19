'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const GameDay = require('./game-day-availability');

function reconcile(input) {
  assert.equal(typeof GameDay.reconcileOfficialInactiveReport, 'function',
    'official inactive reconciliation must be isolated in the actual game-day ingestion module');
  return GameDay.reconcileOfficialInactiveReport(input);
}

const kickoffIso = '2026-12-20T18:00:00.000Z';
const baseReport = {
  ok: true,
  complete: true,
  source: 'NFL.com official game-day inactive report',
  url: 'https://www.nfl.com/news/week-15-inactives',
  title: 'Week 15 inactives',
  week: 15,
  homeTeam: 'TB',
  awayTeam: 'ATL',
  publishedAt: '2026-12-20T16:45:00.000Z',
  fetchedAt: '2026-12-20T17:00:00.000Z',
  sourceSha256: 'a'.repeat(64),
  inactiveByTeam: { TB: ['mike evans'], ATL: ['drake london'] },
  inactiveDisplayNamesByTeam: { TB: ['Mike Evans'], ATL: ['Drake London'] },
  inactiveCounts: { TB: 1, ATL: 1 },
};
const game = { gameId: 'game-1', week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso };
const player = { gsis_id: 'gsis-10', name: 'Drake London', team: 'ATL' };
const rosterRows = [
  { gsis_id: 'gsis-10', full_name: 'Drake London', team: 'ATL', season: 2026, week: 15, status: 'ACT' },
];

test('explicit official inactive listing is verified out evidence matched through the weekly roster identity', () => {
  const result = reconcile({ report: baseReport, game, player, rosterRows });
  assert.equal(result.status, 'out');
  assert.equal(result.evidenceStatus, 'verified_official_inactive');
  assert.equal(result.matchedBy, 'gsis_roster_name');
  assert.equal(result.sourceUrl, baseReport.url);
  assert.equal(result.sourceSha256, baseReport.sourceSha256);
});

test('omission means active only with a complete, fresh, pre-kickoff report and ACT weekly roster row', () => {
  const report = { ...baseReport, inactiveByTeam: { TB: ['mike evans'], ATL: [] } };
  const result = reconcile({ report, game, player, rosterRows });
  assert.equal(result.status, 'active');
  assert.equal(result.evidenceStatus, 'verified_official_not_listed');
});

test('partial or explicitly incomplete report cannot promote an omitted player to active', () => {
  const report = { ...baseReport, complete: false, inactiveByTeam: { TB: [], ATL: [] } };
  const result = reconcile({ report, game, player, rosterRows });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'incomplete_report');
});

test('missing completeness metadata is unknown rather than assumed complete', () => {
  const { complete, ...report } = { ...baseReport, inactiveByTeam: { TB: [], ATL: [] } };
  const result = reconcile({ report, game, player, rosterRows });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'incomplete_report');
});

test('post-kickoff and stale reports cannot establish pregame active status', () => {
  for (const report of [
    { ...baseReport, inactiveByTeam: { TB: [], ATL: [] }, publishedAt: kickoffIso, fetchedAt: '2026-12-20T18:01:00.000Z' },
    { ...baseReport, inactiveByTeam: { TB: [], ATL: [] }, publishedAt: '2026-12-20T16:20:00.000Z', fetchedAt: '2026-12-20T16:29:00.000Z' },
  ]) {
    const result = reconcile({ report, game, player, rosterRows });
    assert.equal(result.status, 'unknown');
    assert.equal(result.evidenceStatus, 'not_pregame_evidence');
  }
});

test('report for a different week or team pairing cannot be applied to the player', () => {
  for (const report of [
    { ...baseReport, week: 14 },
    { ...baseReport, homeTeam: 'NO', awayTeam: 'CAR' },
  ]) {
    const result = reconcile({ report, game, player, rosterRows });
    assert.equal(result.status, 'unknown');
    assert.equal(result.evidenceStatus, 'scope_mismatch');
  }
});

test('ambiguous weekly-roster name match without a unique GSIS identity requires review', () => {
  const result = reconcile({
    report: baseReport, game, player: { name: 'Drake London', team: 'ATL' },
    rosterRows: [
      ...rosterRows,
      { gsis_id: 'gsis-11', full_name: 'Drake London', team: 'ATL', season: 2026, week: 15, status: 'ACT' },
    ],
  });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reviewRequired, true);
  assert.equal(result.evidenceStatus, 'ambiguous_player_match');
});

test('official omission cannot silently erase conflicting primary injury out status', () => {
  const report = { ...baseReport, inactiveByTeam: { TB: ['mike evans'], ATL: [] } };
  const result = reconcile({ report, game, player, rosterRows,
    primaryAvailability: { status: 'out', source: 'primary_injury_adjudication' } });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reviewRequired, true);
  assert.equal(result.evidenceStatus, 'source_conflict');
  assert.equal(result.conflicts.length, 1);
});

test('explicit official inactive status wins over conflicting active designation but retains review', () => {
  const result = reconcile({ report: baseReport, game, player, rosterRows,
    primaryAvailability: { status: 'active', source: 'primary_injury_adjudication' } });
  assert.equal(result.status, 'out');
  assert.equal(result.evidenceStatus, 'verified_official_inactive');
  assert.equal(result.reviewRequired, true);
});

test('invalid or missing timestamps fail closed and retain official source provenance', () => {
  for (const report of [
    { ...baseReport, publishedAt: 'not-a-date' },
    { ...baseReport, fetchedAt: null },
  ]) {
    const result = reconcile({ report, game, player, rosterRows });
    assert.equal(result.status, 'unknown');
    assert.equal(result.evidenceStatus, 'invalid_source_timestamp');
    assert.equal(result.sourceUrl, baseReport.url);
  }
});

test('doubtful designation remains out even when omitted from the official inactive list', () => {
  const report = { ...baseReport, inactiveByTeam: { TB: ['mike evans'], ATL: [] } };
  const result = reconcile({ report, game, player, rosterRows,
    primaryAvailability: { status: 'doubtful', source: 'primary_injury_adjudication' } });
  assert.equal(result.status, 'out');
  assert.equal(result.evidenceStatus, 'primary_doubtful');
});

test('source transport and SHA-256 provenance must be verifiable', () => {
  const insecure = { ...baseReport, url: 'http://www.nfl.com/news/week-15-inactives' };
  const insecureResult = reconcile({ report: insecure, game, player, rosterRows });
  assert.equal(insecureResult.status, 'unknown');
  assert.equal(insecureResult.evidenceStatus, 'unverified_official_source');

  const badHash = { ...baseReport, sourceSha256: 'not-a-sha256' };
  const hashResult = reconcile({ report: badHash, game, player, rosterRows });
  assert.equal(hashResult.status, 'unknown');
  assert.equal(hashResult.evidenceStatus, 'invalid_source_integrity');
});
