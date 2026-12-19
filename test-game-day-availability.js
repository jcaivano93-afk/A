'use strict';

const assert = require('node:assert/strict');
const Gameday = require('./game-day-availability');

const kickoffIso = '2026-12-17T23:15:00.000Z';
const fetchedAt = '2026-12-17T21:45:00.000Z';
const publishedAt = '2026-12-17T21:30:00.000Z';
const html = `
<html><head><title>Falcons vs. Buccaneers Week 15 inactives: Players ruled out</title></head>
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
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, publishedAt,
});
assert.equal(report.ok, true);
assert.equal(report.complete, true);
assert.equal(report.inactiveByTeam.ATL.length, 6);
assert.equal(report.inactiveByTeam.TB.length, 6);
assert.match(report.sourceSha256, /^[a-f0-9]{64}$/);
assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
assert.equal(report.reportSha256, Gameday.computeOfficialInactiveReportSha256(report));

const audits = [
  { gsis_id: 'out1', name: 'Drake London', team: 'ATL', week: 15, flags: [],
    injury: { status: 'unknown', playable: null }, reviewRequired: true, hardOut: false },
  { gsis_id: 'active1', name: 'Bijan Robinson', team: 'ATL', week: 15, flags: [
    { code: 'no_current_injury_record', severity: 'review' },
  ], injury: { status: 'unknown', playable: null }, reviewRequired: true, hardOut: false },
  { gsis_id: 'questionable1', name: 'Mike Evans', team: 'TB', week: 15, flags: [
    { code: 'questionable_medical_status', severity: 'review' },
  ], injury: { status: 'questionable', playable: null }, reviewRequired: true, hardOut: false },
  { gsis_id: 'doubtful1', name: 'Player Doubtful', team: 'TB', week: 15, flags: [],
    injury: { status: 'out', playable: false }, reviewRequired: false, hardOut: true },
  { gsis_id: 'ina1', name: 'Player Inactive Roster', team: 'ATL', week: 15, flags: [
    { code: 'no_current_injury_record', severity: 'review' },
  ], injury: { status: 'unknown', playable: null }, reviewRequired: true, hardOut: false },
];
const rosterRows = [
  { gsis_id: 'out1', team: 'ATL', season: 2026, week: 15, status: 'ACT', full_name: 'Drake London' },
  { gsis_id: 'active1', team: 'ATL', season: 2026, week: 15, status: 'ACT', full_name: 'Bijan Robinson' },
  { gsis_id: 'questionable1', team: 'TB', season: 2026, week: 15, status: 'ACT', full_name: 'Mike Evans' },
  { gsis_id: 'doubtful1', team: 'TB', season: 2026, week: 15, status: 'ACT', full_name: 'Player Doubtful' },
  { gsis_id: 'ina1', team: 'ATL', season: 2026, week: 15, status: 'INA', full_name: 'Player Inactive Roster' },
];
const applied = Gameday.applyOfficialInactiveReport({ audits, rosterRows, report,
  game: { week: 15, homeTeam: 'TB', awayTeam: 'ATL' }, kickoffIso });
assert.equal(applied.applied, true);
assert.equal(applied.confirmedInactive, 1);
assert.equal(applied.confirmedActive, 2);
assert.equal(audits[0].injury.status, 'out');
assert.equal(audits[0].gameDayAvailability.status, 'out');
assert.equal(audits[1].injury.status, 'available');
assert.equal(audits[1].reviewRequired, false);
assert.equal(audits[1].gameDayAvailability.status, 'active');
assert.equal(audits[2].injury.status, 'available', 'a questionable player absent from a complete inactive list is confirmed active when on the active roster');
assert.equal(audits[3].injury.status, 'out', 'the user policy keeps doubtful players out');
assert.equal(audits[4].injury.status, 'unknown', 'ACT complement logic must not promote non-active-roster status codes');

const incomplete = html.replace('<li>LB SirVocea Dennis</li><li>S Tykee Smith</li>', '');
assert.equal(Gameday.parseOfficialInactiveReport({
  html: incomplete, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, publishedAt,
}).ok, false, 'a short list cannot be treated as a complete official report');

assert.equal(Gameday.parseOfficialInactiveReport({
  html, finalUrl: 'https://example.com/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt,
}).reason, 'not_official_nfl_host');

assert.equal(Gameday.parseOfficialInactiveReport({
  html, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, publishedAt,
  fetchedAt: '2026-12-17T23:16:00.000Z',
}).reason, 'not_fetched_before_kickoff');

assert.equal(Gameday.parseOfficialInactiveReport({
  html, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt,
  publishedAt: '2025-12-17T21:30:00.000Z',
}).reason, 'not_a_2026_published_before_kickoff_report');

assert.equal(Gameday.parseOfficialInactiveReport({
  html, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt,
  publishedAt: '2026-12-17T23:16:00.000Z',
}).reason, 'not_a_2026_published_before_kickoff_report');

assert.equal(Gameday.canonicalTeam('LA'), 'LAR');
assert.equal(Gameday.canonicalTeam('JAC'), 'JAX');

console.log('PASS official NFL game-day inactive verification and active-roster complement tests');
