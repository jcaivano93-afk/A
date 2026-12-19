'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const GameDay = require('./game-day-availability');
const Gaps = require('./gaps');
const Adjudication = require('./player-adjudication');
const SOURCE_HTML = '<html><head><link rel="canonical" href="https://www.nfl.com/news/week-15-inactives"><meta property="article:published_time" content="2026-12-20T16:45:00.000Z"><title>Week 15 inactives</title></head><body>' +
  '<h3>BUCCANEERS</h3><ul><li>Mike Evans</li><li>Player One</li><li>Player Two</li><li>Player Three</li><li>Player Four</li></ul>' +
  '<h3>FALCONS</h3><ul><li>Drake London</li><li>Falcon One</li><li>Falcon Two</li><li>Falcon Three</li><li>Falcon Four</li></ul></body></html>';
const SOURCE_BYTES = Buffer.from(SOURCE_HTML);
const SOURCE_SHA256 = require('node:crypto').createHash('sha256').update(SOURCE_BYTES).digest('hex');

function identityEvidenceFor(player, row) {
  if (!player?.gsis_id || !player?.espn_id || !row) return null;
  const slug = String(player.name || player.full_name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return { status: 'verified', eligible: true, gsisId: String(player.gsis_id), espnId: String(player.espn_id),
    name: String(player.name || player.full_name || '').toLowerCase(), dateOfBirth: '1999-05-01',
    team: String(player.team || '').toUpperCase(), matchedBy: 'exact_normalized_name_date_of_birth_and_team',
    sources: {
      nfl: { url: 'https://www.nfl.com/players/' + slug + '/', fetchedAt: '2026-12-20T16:59:00.000Z' },
      espn: { url: row.sourceUrl, fetchedAt: row.fetchedAt, sourceTimestamp: row.sourceTimestamp, espnId: row.espn_id },
      gsis: { provenance: { url: 'https://github.com/nflverse/nflverse-data/releases/download/players/players.csv',
        fetchedAt: '2026-12-20T16:00:00.000Z' } },
    } };
}
function reconcile(input) {
  assert.equal(typeof GameDay.reconcileOfficialInactiveReport, 'function',
    'official inactive reconciliation must be isolated in the actual game-day ingestion module');
  const row = (input.rosterRows || []).find(x => String(x.gsis_id || '') === String(input.player?.gsis_id || '') &&
    String(x.espn_id || '') === String(input.player?.espn_id || ''));
  return GameDay.reconcileOfficialInactiveReport({ sourceArtifactBytes: SOURCE_BYTES,
    identityEvidence: input.identityEvidence || identityEvidenceFor(input.player, row), ...input });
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
  publisherPublishedAt: '2026-12-20T16:45:00.000Z',
  discoveredAt: '2026-12-20T16:50:00.000Z',
  fetchedAt: '2026-12-20T17:00:00.000Z',
  sourceSha256: SOURCE_SHA256,
  sourceArtifact: { schemaVersion: 1, sha256: SOURCE_SHA256, bytes: SOURCE_BYTES.length,
    pathname: 'gridiron-edge/game-day-source/' + SOURCE_SHA256 + '.html', contentType: 'text/html; charset=utf-8' },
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
function espnRosterRow({ gsis_id, espn_id, full_name, team = 'ATL', status = 'ACT' }) {
  const teamId = team === 'ATL' ? '1' : '27';
  const row = { gsis_id, espn_id, full_name, team, season: 2026, week: 15, status,
    rosterGroup: status === 'ACT' ? 'offense' : 'injuredReserveOrOut',
    identityMappingStatus: 'verified_independent_name_dob_team',
    source: 'ESPN NFL team roster API',
    sourceUrl: `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${teamId}/roster?limit=500`,
    sourceTimestamp: '2026-12-20T16:59:00.000Z', fetchedAt: '2026-12-20T17:00:00.000Z',
    sourceTeamId: teamId, sourceTeam: team };
  row.identityEvidence = identityEvidenceFor({ gsis_id, espn_id, name: full_name, team }, row);
  return row;
}
const player = { gsis_id: 'gsis-10', espn_id: 'espn-10', name: 'Drake London', team: 'ATL' };
const rosterRows = [espnRosterRow({ gsis_id: 'gsis-10', espn_id: 'espn-10', full_name: 'Drake London' })];

test('explicit official inactive listing is verified through the ESPN roster crosswalk', () => {
  const result = reconcile({ report: baseReport, game, player, rosterRows });
  assert.equal(result.status, 'out');
  assert.equal(result.evidenceStatus, 'verified_official_inactive');
  assert.equal(result.matchedBy, 'independent_nfl_espn_gsis_name_dob_team_match');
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
    { ...baseReport, publisherPublishedAt: kickoffIso, fetchedAt: '2026-12-20T18:01:00.000Z' },
    { ...baseReport, publisherPublishedAt: '2026-12-20T16:20:00.000Z', fetchedAt: '2026-12-20T16:29:00.000Z' },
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

test('ambiguous ESPN roster name match without a unique player identity requires review', () => {
  const result = reconcile({
    report: baseReport, game, player: { gsis_id: 'gsis-10', espn_id: 'espn-10', name: 'Drake London', team: 'ATL' },
    rosterRows: [
      ...rosterRows,
      espnRosterRow({ gsis_id: 'gsis-11', espn_id: 'espn-11', full_name: 'Drake London' }),
    ],
  });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reviewRequired, true);
  assert.equal(result.evidenceStatus, 'ambiguous_player_match');
});

test('weekly nflverse roster rows cannot establish official inactive identity without fresh ESPN roster provenance', () => {
  const legacyRows = [{ gsis_id: 'gsis-10', espn_id: 'espn-10', full_name: 'Drake London',
    team: 'ATL', season: 2026, week: 15, status: 'ACT' }];
  const result = reconcile({ report: baseReport, game, player, rosterRows: legacyRows });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'invalid_or_stale_independent_roster_source');
});

test('stale ESPN roster evidence cannot confirm either inactive identity or active-list omission', () => {
  const staleRows = [espnRosterRow({ gsis_id: 'gsis-10', espn_id: 'espn-10', full_name: 'Drake London' })]
    .map(row => ({ ...row, sourceTimestamp: '2026-12-20T16:00:00.000Z',
      fetchedAt: '2026-12-20T16:05:00.000Z' }));
  const result = reconcile({ report: baseReport, game, player, rosterRows: staleRows });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'invalid_or_stale_independent_roster_source');
});

test('conflicting ESPN athlete ID or legacy ambiguous crosswalk cannot be resolved by name alone', () => {
  const wrongId = reconcile({ report: baseReport, game, player,
    rosterRows: [{ ...rosterRows[0], espn_id: 'different-espn-id' }] });
  assert.equal(wrongId.status, 'unknown');
  assert.equal(wrongId.evidenceStatus, 'independent_player_identity_unverified');

  const legacyAmbiguous = reconcile({ report: baseReport, game, player,
    rosterRows: [{ ...rosterRows[0], identityMappingStatus: 'ambiguous_registry_crosswalk' }] });
  assert.equal(legacyAmbiguous.status, 'unknown');
  assert.equal(legacyAmbiguous.evidenceStatus, 'roster_identity_mismatch');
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
    { ...baseReport, publisherPublishedAt: 'not-a-date' },
    { ...baseReport, fetchedAt: null },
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


test('Google News discovery time cannot substitute for the NFL publisher publication timestamp', () => {
  const { publisherPublishedAt, ...rssOnly } = baseReport;
  rssOnly.publishedAt = rssOnly.discoveredAt;
  rssOnly.reportSha256 = GameDay.computeOfficialInactiveReportSha256(rssOnly);
  const result = reconcile({ report: rssOnly, game, player, rosterRows });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'invalid_source_timestamp');
  assert.equal(result.reviewRequired, true);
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
    espnRosterRow({ gsis_id: 'gsis-11', espn_id: 'espn-11', full_name: 'Drake London' }),
  ];
  for (const id of ['gsis-10', 'gsis-11']) {
    const result = reconcile({ report: baseReport, game,
      player: { gsis_id: id, espn_id: id === 'gsis-10' ? 'espn-10' : 'espn-11', name: 'Drake London', team: 'ATL' }, rosterRows: duplicateRoster });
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


test('legacy cached inactive evidence without publisher provenance fails closed', () => {
  const legacy = { ...baseReport, publishedAt: baseReport.discoveredAt };
  delete legacy.publisherPublishedAt;
  delete legacy.discoveredAt;
  delete legacy.reportSha256;
  const result = reconcile({ report: legacy, game, player, rosterRows });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'invalid_source_integrity');
  assert.equal(result.reviewRequired, true);

  const audits = [{ gsis_id: player.gsis_id, name: player.name, team: player.team,
    injury: { status: 'available' }, reviewRequired: false, availabilityHold: false }];
  const applied = GameDay.applyOfficialInactiveReport({ audits, rosterRows, report: legacy, game, sourceArtifactBytes: SOURCE_BYTES });
  assert.equal(applied.confirmedActive, 0);
  assert.equal(applied.confirmedInactive, 0);
  assert.equal(applied.unresolved, 1);
  assert.equal(audits[0].hardOut, undefined);
  assert.equal(audits[0].reviewRequired, true);
  assert.equal(audits[0].availabilityHold, true);
});

test('publisher date extraction uses the matching NewsArticle datePublished, not unrelated JSON-LD or dateModified', () => {
  const articleUrl = 'https://www.nfl.com/news/week-15-inactives';
  const html = '<script type="application/ld+json">' +
    '{"@type":"Organization","datePublished":"2020-01-01T00:00:00Z"}' +
    '</script><script type="application/ld+json">' +
    '{"@type":"NewsArticle","url":"' + articleUrl + '",' +
    '"datePublished":"2026-12-20T16:45:00.000Z",' +
    '"dateModified":"2026-12-20T17:30:00.000Z"}' +
    '</script>';
  assert.equal(GameDay.extractOfficialPublisherPublishedAt(html, articleUrl),
    '2026-12-20T16:45:00.000Z');
  assert.equal(GameDay.extractOfficialPublisherPublishedAt(html,
    'https://www.nfl.com/news/a-different-article'), null);
});

test('publisher metadata extraction rejects non-canonical NFL subdomains', () => {
  const fakeUrl = 'https://evil.nfl.com/news/week-15-inactives';
  const html = '<script type="application/ld+json">' +
    '{"@type":"NewsArticle","url":"' + fakeUrl + '",' +
    '"datePublished":"2026-12-20T16:45:00Z"}</script>';
  assert.equal(GameDay.extractOfficialPublisherPublishedAt(html, fakeUrl), null);
  const result = reconcile({ report: { ...baseReport, url: fakeUrl }, game, player, rosterRows });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'unverified_official_source');
});



test('legacy accepted cache entry is returned as unknown and held, never as active or inactive', async () => {
  const legacy = { ...baseReport, publishedAt: baseReport.discoveredAt };
  delete legacy.publisherPublishedAt;
  delete legacy.discoveredAt;
  delete legacy.reportSha256;
  const gameId = 'legacy-cache-game';
  const now = Date.parse(kickoffIso) - 30 * 60 * 1000;
  const query = `site:nfl.com/news inactives "Week 15" "${Adjudication.TEAM_NAMES.ATL[0]}" "${Adjudication.TEAM_NAMES.TB[0]}"`;
  const queryKey = query + ' poll-slot:' + Math.floor(now / (15 * 60 * 1000));
  const before = Gaps.state.searchLog.length;
  Gaps.state.searchLog.push({ gameId, query: queryKey, accepted: true,
    sources: [{ kind: 'official_game_day_inactives', report: legacy }] });
  try {
    const audits = [{ gsis_id: player.gsis_id, name: player.name, team: player.team,
      injury: { status: 'available' }, reviewRequired: false, availabilityHold: false }];
    const result = await GameDay.resolveGameDayAvailability({
      game: { game_id: gameId, week: 15, home_team: 'TB', away_team: 'ATL', kickoff_iso: kickoffIso },
      week: 15, audits, rosterRows, kickoffIso, now,
      fetchImpl: async () => { throw new Error('legacy cache hit must not fetch'); },
    });
    assert.equal(result.cached, true);
    assert.equal(result.confirmedActive, 0);
    assert.equal(result.confirmedInactive, 0);
    assert.equal(result.unresolved, 1);
    assert.equal(audits[0].gameDayAvailability.status, 'unknown');
    assert.equal(audits[0].reviewRequired, true);
    assert.equal(audits[0].availabilityHold, true);
    assert.notEqual(audits[0].hardOut, true);
  } finally {
    Gaps.state.searchLog.splice(before);
  }
});


test('source artifact bytes are independently re-hashed before inactive evidence is accepted', () => {
  const wrongBytes = Buffer.from('<html>different bytes</html>');
  const result = GameDay.reconcileOfficialInactiveReport({ report: baseReport, game, player, rosterRows,
    identityEvidence: identityEvidenceFor(player, rosterRows[0]), sourceArtifactBytes: wrongBytes });
  assert.equal(result.status, 'unknown');
  assert.equal(result.evidenceStatus, 'invalid_source_integrity');
  assert.equal(result.reviewRequired, true);
});

test('durable source artifact reader verifies content address and exact byte count', async () => {
  const ref = baseReport.sourceArtifact;
  const verified = await GameDay.readOfficialSourceArtifact(ref, { readArtifactImpl: async () => SOURCE_BYTES });
  assert.equal(verified.equals(SOURCE_BYTES), true);
  await assert.rejects(() => GameDay.readOfficialSourceArtifact(ref, {
    readArtifactImpl: async () => Buffer.from('<html>tampered</html>'),
  }), /independent SHA-256 or byte-count verification/);
});

test('valid cached report is applied only after its durable source artifact is independently verified', async () => {
  const gameId = 'verified-cache-game';
  const now = Date.parse(kickoffIso) - 30 * 60 * 1000;
  const query = `site:nfl.com/news inactives "Week 15" "${Adjudication.TEAM_NAMES.ATL[0]}" "${Adjudication.TEAM_NAMES.TB[0]}"`;
  const queryKey = query + ' poll-slot:' + Math.floor(now / (15 * 60 * 1000));
  const before = Gaps.state.searchLog.length;
  Gaps.state.searchLog.push({ gameId, query: queryKey, accepted: true,
    sources: [{ kind: 'official_game_day_inactives', report: baseReport }] });
  try {
    const makeAudits = () => [{ gsis_id: player.gsis_id, espn_id: player.espn_id, name: player.name, team: player.team,
      injury: { status: 'available' }, reviewRequired: false, availabilityHold: false }];
    const validAudits = makeAudits();
    const valid = await GameDay.resolveGameDayAvailability({
      game: { game_id: gameId, week: 15, home_team: 'TB', away_team: 'ATL', kickoff_iso: kickoffIso },
      week: 15, audits: validAudits, rosterRows, kickoffIso, now,
      identityEvidenceByGsis: { [player.gsis_id]: identityEvidenceFor(player, rosterRows[0]) },
      fetchImpl: async () => { throw new Error('verified cache hit must not fetch'); },
      readArtifactImpl: async ref => { assert.equal(ref.sha256, SOURCE_SHA256); return SOURCE_BYTES; },
    });
    assert.equal(valid.confirmedInactive, 1);
    assert.equal(validAudits[0].gameDayAvailability.status, 'out');
    const tamperedAudits = makeAudits();
    const tampered = await GameDay.resolveGameDayAvailability({
      game: { game_id: gameId, week: 15, home_team: 'TB', away_team: 'ATL', kickoff_iso: kickoffIso },
      week: 15, audits: tamperedAudits, rosterRows, kickoffIso, now,
      identityEvidenceByGsis: { [player.gsis_id]: identityEvidenceFor(player, rosterRows[0]) },
      fetchImpl: async () => { throw new Error('tampered cache hit must not fetch'); },
      readArtifactImpl: async () => Buffer.from('<html>tampered</html>'),
    });
    assert.equal(tampered.confirmedInactive, 0);
    assert.equal(tampered.unresolved, 1);
    assert.equal(tamperedAudits[0].gameDayAvailability.status, 'unknown');
    assert.equal(tamperedAudits[0].reviewRequired, true);
  } finally {
    Gaps.state.searchLog.splice(before);
  }
});

test('source HTML staging writes a content-addressed artifact that can be re-read and verified', async () => {
  const ref = GameDay.stageOfficialSourceArtifact(SOURCE_BYTES);
  assert.equal(ref.sha256, SOURCE_SHA256);
  assert.equal(ref.bytes, SOURCE_BYTES.length);
  assert.equal(ref.pathname, 'gridiron-edge/game-day-source/' + SOURCE_SHA256 + '.html');
  const bytes = await GameDay.readOfficialSourceArtifact(ref);
  assert.equal(bytes.equals(SOURCE_BYTES), true);
});

test('publisher meta timestamp fallback requires a canonical URL matching the fetched NFL article', () => {
  const url = 'https://www.nfl.com/news/week-15-inactives';
  const meta = '<meta property="article:published_time" content="2026-12-20T16:45:00Z">';
  assert.equal(GameDay.extractOfficialPublisherPublishedAt('<html><head>' + meta + '</head></html>', url), null);
  const canonical = '<link rel="canonical" href="' + url + '">';
  assert.equal(GameDay.extractOfficialPublisherPublishedAt('<html><head>' + canonical + meta + '</head></html>', url),
    '2026-12-20T16:45:00.000Z');
  const wrongCanonical = '<link rel="canonical" href="https://www.nfl.com/news/other-article">';
  assert.equal(GameDay.extractOfficialPublisherPublishedAt('<html><head>' + wrongCanonical + meta + '</head></html>', url), null);
});
