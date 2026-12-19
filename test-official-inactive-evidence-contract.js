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
  sourceId: 'nfl_official',
  category: 'availability',
  sourceRole: 'primary',
  url: 'https://www.nfl.com/news/week-15-inactives',
  title: 'Week 15 inactives',
  week: 15,
  homeTeam: 'TB',
  awayTeam: 'ATL',
  sourceTimestamp: '2026-12-20T16:45:00.000Z',
  publishedAt: '2026-12-20T16:45:00.000Z',
  fetchedAt: '2026-12-20T17:00:00.000Z',
  retrievedAt: '2026-12-20T17:00:00.000Z',
  discoveryProvider: 'google_news_rss',
  discoveryQuery: 'site:nfl.com/news inactives Week 15',
  discoveredAt: '2026-12-20T16:55:00.000Z',
  discoveryPublishedAt: '2026-12-20T16:40:00.000Z',
  contentFetched: true,
  contentSha256: 'a'.repeat(64),
  sourceSha256: 'a'.repeat(64),
  inactiveByTeam: {
    TB: ['mike evans', 'player one', 'player two', 'player three', 'player four'],
    ATL: ['drake london', 'falcon one', 'falcon two', 'falcon three', 'falcon four'],
  },
  inactiveDisplayNamesByTeam: {
    TB: ['Mike Evans', 'Player One', 'Player Two', 'Player Three', 'Player Four'],
    ATL: ['Drake London', 'Falcon One', 'Falcon Two', 'Falcon Three', 'Falcon Four'],
  },
  inactiveCounts: { TB: 5, ATL: 5 },
};
baseReport.reportSha256 = GameDay.computeOfficialInactiveReportSha256(baseReport);
const game = { gameId: 'game-1', week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso };
const player = { gsis_id: 'gsis-10', name: 'Drake London', team: 'ATL' };
const rosterRows = [
  { gsis_id: 'gsis-10', full_name: 'Drake London', team: 'ATL', season: 2026, week: 15, status: 'ACT' },
];

test('explicit official inactive listing is verified out evidence matched through the weekly roster identity', () => {
  const result = reconcile({ report: baseReport, game, player, rosterRows });
  assert.equal(result.status, 'out', JSON.stringify(result));
  assert.equal(result.evidenceStatus, 'verified_official_inactive');
  assert.equal(result.matchedBy, 'gsis_roster_name');
  assert.equal(result.sourceUrl, baseReport.url);
  assert.equal(result.sourceSha256, baseReport.sourceSha256);
});

test('omission means active only with a complete, fresh, pre-kickoff report and ACT weekly roster row', () => {
  const report = { ...baseReport, inactiveByTeam: { ...baseReport.inactiveByTeam,
    ATL: ['falcon one', 'falcon two', 'falcon three', 'falcon four', 'falcon five'] },
    inactiveCounts: { TB: 5, ATL: 5 } };
  report.reportSha256 = GameDay.computeOfficialInactiveReportSha256(report);
  const result = reconcile({ report, game, player, rosterRows });
  assert.equal(result.status, 'active');
  assert.equal(result.evidenceStatus, 'verified_official_not_listed');
});

test('official active-roster evidence does not clear unknown or questionable medical review', () => {
  const report = { ...baseReport, inactiveByTeam: { ...baseReport.inactiveByTeam,
    ATL: ['falcon one', 'falcon two', 'falcon three', 'falcon four', 'falcon five'] },
    inactiveCounts: { TB: 5, ATL: 5 } };
  report.reportSha256 = GameDay.computeOfficialInactiveReportSha256(report);
  for (const status of ['unknown', 'questionable']) {
    const result = reconcile({ report, game, player, rosterRows,
      primaryAvailability: { status, source: 'primary_injury_adjudication' } });
    assert.equal(result.status, 'active', 'the report records game-day roster presence');
    assert.equal(result.reviewRequired, true, 'medical uncertainty remains separately held');
  }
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
    { ...baseReport, sourceTimestamp: kickoffIso, publishedAt: kickoffIso, fetchedAt: '2026-12-20T18:01:00.000Z', retrievedAt: '2026-12-20T18:01:00.000Z' },
    { ...baseReport, sourceTimestamp: '2026-12-20T16:20:00.000Z', publishedAt: '2026-12-20T16:20:00.000Z', fetchedAt: '2026-12-20T16:29:00.000Z', retrievedAt: '2026-12-20T16:29:00.000Z' },
  ]) {
    report.reportSha256 = GameDay.computeOfficialInactiveReportSha256(report);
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
    report.reportSha256 = GameDay.computeOfficialInactiveReportSha256(report);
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
  const report = { ...baseReport, inactiveByTeam: { ...baseReport.inactiveByTeam,
    ATL: ['falcon one', 'falcon two', 'falcon three', 'falcon four', 'falcon five'] },
    inactiveCounts: { TB: 5, ATL: 5 } };
  report.reportSha256 = GameDay.computeOfficialInactiveReportSha256(report);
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
    { ...baseReport, sourceTimestamp: 'not-a-date', publishedAt: 'not-a-date' },
    { ...baseReport, fetchedAt: null, retrievedAt: null },
  ]) {
    report.reportSha256 = GameDay.computeOfficialInactiveReportSha256(report);
    const result = reconcile({ report, game, player, rosterRows });
    assert.equal(result.status, 'unknown');
    assert.equal(result.evidenceStatus, 'invalid_source_timestamp');
    assert.equal(result.sourceUrl, baseReport.url);
  }
});

test('doubtful designation remains out even when omitted from the official inactive list', () => {
  const report = { ...baseReport, inactiveByTeam: { ...baseReport.inactiveByTeam,
    ATL: ['falcon one', 'falcon two', 'falcon three', 'falcon four', 'falcon five'] },
    inactiveCounts: { TB: 5, ATL: 5 } };
  report.reportSha256 = GameDay.computeOfficialInactiveReportSha256(report);
  const result = reconcile({ report, game, player, rosterRows,
    primaryAvailability: { status: 'doubtful', source: 'primary_injury_adjudication' } });
  assert.equal(result.status, 'out');
  assert.equal(result.evidenceStatus, 'primary_doubtful');
});

test('source transport and SHA-256 provenance must be verifiable', () => {
  const insecure = { ...baseReport, url: 'http://www.nfl.com/news/week-15-inactives' };
  insecure.reportSha256 = GameDay.computeOfficialInactiveReportSha256(insecure);
  const insecureResult = reconcile({ report: insecure, game, player, rosterRows });
  assert.equal(insecureResult.status, 'unknown');
  assert.equal(insecureResult.evidenceStatus, 'unverified_official_source');

  const badHash = { ...baseReport, sourceSha256: 'not-a-sha256', contentSha256: 'not-a-sha256' };
  const hashResult = reconcile({ report: badHash, game, player, rosterRows });
  assert.equal(hashResult.status, 'unknown');
  assert.equal(hashResult.evidenceStatus, 'invalid_source_integrity');
});


test('reconciliation independently rejects forged complete reports with undersized, duplicate, malformed, or inconsistent lists', () => {
  const invalidReports = [
    { ...baseReport, inactiveByTeam: { ...baseReport.inactiveByTeam, ATL: [] }, inactiveCounts: { TB: 5, ATL: 0 } },
    { ...baseReport, inactiveByTeam: { ...baseReport.inactiveByTeam, ATL: ['one', 'two', 'three', 'four'] }, inactiveCounts: { TB: 5, ATL: 4 } },
    { ...baseReport, inactiveByTeam: { ...baseReport.inactiveByTeam, ATL: ['one', 'two', 'three', 'four', 'four'] }, inactiveCounts: { TB: 5, ATL: 5 } },
    { ...baseReport, inactiveByTeam: { ...baseReport.inactiveByTeam, ATL: ['one', 'two', '', 'four', 'five'] }, inactiveCounts: { TB: 5, ATL: 5 } },
    { ...baseReport, inactiveCounts: { TB: 4, ATL: 5 } },
  ];
  for (const report of invalidReports) {
    report.reportSha256 = GameDay.computeOfficialInactiveReportSha256(report);
    const result = reconcile({ report, game, player, rosterRows });
    assert.equal(result.status, 'unknown');
    assert.equal(result.evidenceStatus, 'incomplete_report');
  }
});

test('a name-only inactive listing cannot mark duplicate-name roster identities out even with GSIS IDs', () => {
  const duplicateRoster = [
    ...rosterRows,
    { gsis_id: 'gsis-11', full_name: 'Drake London', team: 'ATL', season: 2026, week: 15, status: 'ACT' },
  ];
  for (const id of ['gsis-10', 'gsis-11']) {
    const result = reconcile({ report: baseReport, game,
      player: { gsis_id: id, name: 'Drake London', team: 'ATL' }, rosterRows: duplicateRoster });
    assert.equal(result.status, 'unknown');
    assert.equal(result.evidenceStatus, 'ambiguous_player_match');
    assert.equal(result.reviewRequired, true);
  }
});

test('a valid-format report digest fails when normalized report content is changed', () => {
  const tampered = { ...baseReport,
    inactiveByTeam: { ...baseReport.inactiveByTeam, ATL: ['drake london', 'falcon one', 'falcon two', 'falcon three', 'changed name'] } };
  const result = reconcile({ report: tampered, game, player, rosterRows });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'invalid_source_integrity');

  const changedSourceHash = { ...baseReport, sourceSha256: 'b'.repeat(64) };
  const sourceHashResult = reconcile({ report: changedSourceHash, game, player, rosterRows });
  assert.equal(sourceHashResult.status, 'unknown');
  assert.equal(sourceHashResult.evidenceStatus, 'invalid_source_integrity');
});
