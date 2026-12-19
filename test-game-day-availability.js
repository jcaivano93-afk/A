'use strict';

const assert = require('node:assert/strict');
const Gameday = require('./game-day-availability');

const kickoffIso = '2026-12-17T23:15:00.000Z';
const fetchedAt = '2026-12-17T21:45:00.000Z';
const publishedAt = '2026-12-17T21:30:00.000Z';
const html = `
<html><head><link rel="canonical" href="https://www.nfl.com/news/falcons-vs-buccaneers-week-15-inactives"><meta property="article:published_time" content="2026-12-17T21:30:00.000Z"><title>Falcons vs. Buccaneers Week 15 inactives: Players ruled out</title></head>
<body>
<h3>FALCONS</h3><ul>
<li>WR Drake London</li><li>WR Jamal Agnew</li><li>WR Casey Washington</li>
<li>WR Malik Heath</li><li>OL Michael Jerrell</li><li>DL Elijah Garcia</li>
</ul>
<h3>BUCCANEERS</h3><ul>
<li>QB Connor Bazelak</li><li>TE Cade Otton</li><li>OL Elijah Klein</li>
<li>DL Elijah Simmons</li><li>LB SirVocea Dennis</li><li>S Tykee Smith</li>
</ul>
</body></html>`;

const report = Gameday.parseOfficialInactiveReport({
  html, finalUrl: 'https://www.nfl.com/news/falcons-vs-buccaneers-week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, discoveredAt: '2026-12-17T21:35:00.000Z',
});
assert.equal(report.ok, true);
assert.equal(report.complete, true);
assert.equal(report.inactiveByTeam.ATL.length, 6);
assert.equal(report.inactiveByTeam.TB.length, 6);
assert.match(report.sourceSha256, /^[a-f0-9]{64}$/);
assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
assert.equal(report.sourceArtifact.sha256, report.sourceSha256);
assert.equal(report.sourceArtifact.bytes, Buffer.byteLength(html));
assert.equal(report.publisherPublishedAt, publishedAt);
assert.equal(report.discoveredAt, '2026-12-17T21:35:00.000Z', 'RSS discovery time is stored separately from publisher publication time');
assert.equal(report.reportSha256, Gameday.computeOfficialInactiveReportSha256(report));

const audits = [
  { gsis_id: 'out1', espn_id: '100', name: 'Drake London', team: 'ATL', week: 15, flags: [],
    injury: { status: 'unknown', playable: null }, reviewRequired: true, hardOut: false },
  { gsis_id: 'active1', espn_id: '101', name: 'Bijan Robinson', team: 'ATL', week: 15, flags: [
    { code: 'no_current_injury_record', severity: 'review' },
  ], injury: { status: 'unknown', playable: null }, reviewRequired: true, availabilityHold: true, hardOut: false,
    externalSearchStatus: 'pending' },
  { gsis_id: 'questionable1', espn_id: '102', name: 'Mike Evans', team: 'TB', week: 15, flags: [
    { code: 'questionable_medical_status', severity: 'review' },
  ], injury: { status: 'questionable', playable: null }, reviewRequired: true, availabilityHold: true, hardOut: false },
  { gsis_id: 'review1', espn_id: '103', name: 'Review Hold Player', team: 'ATL', week: 15, flags: [
    { code: 'unrelated_source_verification_hold', severity: 'review' },
  ], injury: { status: 'available', playable: true }, reviewRequired: true, availabilityHold: true,
    hardOut: false, externalSearchStatus: 'pending' },
  { gsis_id: 'doubtful1', espn_id: '104', name: 'Player Doubtful', team: 'TB', week: 15, flags: [],
    injury: { status: 'out', playable: false }, reviewRequired: false, hardOut: true },
  { gsis_id: 'ina1', espn_id: '105', name: 'Player Inactive Roster', team: 'ATL', week: 15, flags: [
    { code: 'no_current_injury_record', severity: 'review' },
  ], injury: { status: 'unknown', playable: null }, reviewRequired: true, hardOut: false },
];
function rosterRow({ gsis_id, espn_id, full_name, team = 'ATL', status = 'ACT' }) {
  const teamId = team === 'ATL' ? '1' : '27';
  const row = { gsis_id, espn_id, full_name, team, season: 2026, week: 15, status,
    rosterGroup: status === 'ACT' ? 'offense' : 'injuredReserveOrOut',
    identityMappingStatus: 'verified_independent_name_dob_team',
    source: 'ESPN NFL team roster API',
    sourceUrl: `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${teamId}/roster?limit=500`,
    sourceTimestamp: '2026-12-17T21:50:00.000Z', fetchedAt: '2026-12-17T21:55:00.000Z',
    sourceTeamId: teamId, sourceTeam: team };
  const slug = full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  row.identityEvidence = { status: 'verified', eligible: true, gsisId: gsis_id, espnId: espn_id,
    name: full_name.toLowerCase(), dateOfBirth: '1999-05-01', team,
    matchedBy: 'exact_normalized_name_date_of_birth_and_team',
    sources: { nfl: { url: `https://www.nfl.com/players/${slug}/`, fetchedAt: '2026-12-17T21:54:00.000Z' },
      espn: { url: row.sourceUrl, fetchedAt: row.fetchedAt, sourceTimestamp: row.sourceTimestamp, espnId: espn_id },
      gsis: { provenance: { url: 'https://github.com/nflverse/nflverse-data/releases/download/players/players.csv',
        fetchedAt: '2026-12-17T20:00:00.000Z' } } } };
  return row;
}
const rosterRows = [
  rosterRow({ gsis_id: 'out1', espn_id: '100', full_name: 'Drake London' }),
  rosterRow({ gsis_id: 'active1', espn_id: '101', full_name: 'Bijan Robinson' }),
  rosterRow({ gsis_id: 'questionable1', espn_id: '102', full_name: 'Mike Evans', team: 'TB' }),
  rosterRow({ gsis_id: 'review1', espn_id: '103', full_name: 'Review Hold Player' }),
  rosterRow({ gsis_id: 'doubtful1', espn_id: '104', full_name: 'Player Doubtful', team: 'TB' }),
  rosterRow({ gsis_id: 'ina1', espn_id: '105', full_name: 'Player Inactive Roster', status: 'INA' }),
];
const applied = Gameday.applyOfficialInactiveReport({ audits, rosterRows, report,
  game: { week: 15, homeTeam: 'TB', awayTeam: 'ATL' }, kickoffIso, sourceArtifactBytes: Buffer.from(html),
  identityEvidenceByGsis: Object.fromEntries(rosterRows.map(row => [row.gsis_id, row.identityEvidence])) });
assert.equal(applied.applied, true);
assert.equal(applied.confirmedInactive, 1);
assert.equal(applied.confirmedActive, 3);
assert.equal(audits[0].injury.status, 'out');
assert.equal(audits[0].gameDayAvailability.status, 'out');
assert.equal(audits[1].injury.status, 'unknown', 'official roster presence must not overwrite missing medical evidence');
assert.equal(audits[1].reviewRequired, true, 'no_current_injury_record remains held after ACT confirmation');
assert.equal(audits[1].availabilityHold, true);
assert.equal(audits[1].externalSearchStatus, 'pending', 'roster evidence must not mark unrelated source verification complete');
assert.equal(audits[1].gameDayAvailability.status, 'active', 'game-day roster status is recorded separately from medical status');
assert.equal(audits[1].gameDayAvailability.reviewRequired, true);
assert.equal(audits[2].injury.status, 'questionable', 'official roster presence must not medically clear a questionable designation');
assert.equal(audits[2].reviewRequired, true);
assert.equal(audits[2].availabilityHold, true);
assert.equal(audits[3].injury.status, 'available');
assert.equal(audits[3].reviewRequired, true, 'an unrelated review-level flag remains held');
assert.equal(audits[3].availabilityHold, true);
assert.equal(audits[3].externalSearchStatus, 'pending');
assert.equal(audits[4].injury.status, 'out', 'the user policy keeps doubtful players out');
assert.equal(audits[5].injury.status, 'unknown', 'ACT complement logic must not promote non-active-roster status codes');

const incomplete = html.replace('<li>LB SirVocea Dennis</li><li>S Tykee Smith</li>', '');
assert.equal(Gameday.parseOfficialInactiveReport({
  html: incomplete, finalUrl: 'https://www.nfl.com/news/falcons-vs-buccaneers-week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, discoveredAt: '2026-12-17T21:35:00.000Z',
}).ok, false, 'a short list cannot be treated as a complete official report');

assert.equal(Gameday.parseOfficialInactiveReport({
  html, finalUrl: 'https://example.com/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt,
}).reason, 'not_official_nfl_host');

assert.equal(Gameday.parseOfficialInactiveReport({
  html, finalUrl: 'https://www.nfl.com/news/falcons-vs-buccaneers-week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso,
  fetchedAt: '2026-12-17T23:16:00.000Z',
}).reason, 'not_fetched_before_kickoff');

assert.equal(Gameday.parseOfficialInactiveReport({
  html: html.replace('2026-12-17T21:30:00.000Z', '2025-12-17T21:30:00.000Z'),
  finalUrl: 'https://www.nfl.com/news/falcons-vs-buccaneers-week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt,
}).reason, 'not_a_2026_published_before_kickoff_report');

assert.equal(Gameday.parseOfficialInactiveReport({
  html: html.replace('2026-12-17T21:30:00.000Z', '2026-12-17T23:16:00.000Z'),
  finalUrl: 'https://www.nfl.com/news/falcons-vs-buccaneers-week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt,
}).reason, 'not_a_2026_published_before_kickoff_report');


assert.equal(Gameday.parseOfficialInactiveReport({
  html: html.replace(/<meta[^>]*article:published_time[^>]*>/i, ''),
  finalUrl: 'https://www.nfl.com/news/falcons-vs-buccaneers-week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt,
  discoveredAt: '2026-12-17T21:30:00.000Z',
}).reason, 'missing_nfl_publisher_publication_timestamp',
'Google News discovery time cannot substitute for missing NFL publisher metadata');

assert.equal(Gameday.canonicalTeam('LA'), 'LAR');
assert.equal(Gameday.canonicalTeam('JAC'), 'JAX');

console.log('PASS official NFL game-day inactive verification and active-roster complement tests');
