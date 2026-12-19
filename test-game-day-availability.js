'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Gameday = require('./game-day-availability');
const Gaps = require('./gaps');

const kickoffIso = '2026-12-17T23:15:00.000Z';
const fetchedAt = '2026-12-17T21:45:00.000Z';
const discoveryPublishedAt = '2026-12-17T21:30:00.000Z';
const publisherPublishedAt = '2026-12-17T21:25:00.000Z';
const discoveredAt = '2026-12-17T21:35:00.000Z';
const html = `
<html><head><meta property="article:published_time" content="2026-12-17T21:25:00.000Z"><title>Falcons vs. Buccaneers Week 15 inactives: Players ruled out</title></head>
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
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, discoveryPublishedAt, discoveryProvider: 'google_news_rss', discoveryQuery: 'site:nfl.com/news inactives', discoveredAt,
});
assert.equal(report.ok, true, 'official inactive parser rejected fixture: ' + report.reason);
assert.equal(report.complete, true);
assert.equal(report.sourceId, 'nfl_official');
assert.equal(report.sourceTimestamp, publisherPublishedAt);
assert.equal(report.publishedAt, publisherPublishedAt);
assert.equal(report.discoveryPublishedAt, discoveryPublishedAt,
  'Google News publication time must remain separate from the publisher page timestamp');
assert.equal(report.discoveryProvider, 'google_news_rss');
assert.equal(report.inactiveByTeam.ATL.length, 6);
assert.equal(report.inactiveByTeam.TB.length, 6);
assert.match(report.sourceSha256, /^[a-f0-9]{64}$/);
assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
assert.equal(report.reportSha256, Gameday.computeOfficialInactiveReportSha256(report));

const legacyDiscoveryOnlyReport = {
  ...report,
  sourceTimestamp: null,
  discoveryPublishedAt: null,
};
legacyDiscoveryOnlyReport.reportSha256 = Gameday.computeOfficialInactiveReportSha256(legacyDiscoveryOnlyReport);
const discoveryOnlyReconciliation = Gameday.reconcileOfficialInactiveReport({
  report: legacyDiscoveryOnlyReport,
  game: { week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso },
  player: { gsis_id: 'out1', name: 'Drake London', team: 'ATL' },
  rosterRows: [{ gsis_id: 'out1', full_name: 'Drake London', team: 'ATL', season: 2026, week: 15, status: 'ACT' }],
});
assert.equal(discoveryOnlyReconciliation.status, 'unknown');
assert.equal(discoveryOnlyReconciliation.evidenceStatus, 'invalid_source_timestamp',
  'Google discovery publication time alone cannot qualify an inactive report');

const audits = [
  { gsis_id: 'out1', name: 'Drake London', team: 'ATL', week: 15, flags: [],
    injury: { status: 'unknown', playable: null }, reviewRequired: true, hardOut: false },
  { gsis_id: 'active1', name: 'Bijan Robinson', team: 'ATL', week: 15, flags: [
    { code: 'no_current_injury_record', severity: 'review' },
  ], injury: { status: 'unknown', playable: null }, reviewRequired: true, availabilityHold: true, hardOut: false,
    externalSearchStatus: 'pending' },
  { gsis_id: 'questionable1', name: 'Mike Evans', team: 'TB', week: 15, flags: [
    { code: 'questionable_medical_status', severity: 'review' },
  ], injury: { status: 'questionable', playable: null }, reviewRequired: true, availabilityHold: true, hardOut: false },
  { gsis_id: 'review1', name: 'Review Hold Player', team: 'ATL', week: 15, flags: [
    { code: 'unrelated_source_verification_hold', severity: 'review' },
  ], injury: { status: 'available', playable: true }, reviewRequired: true, availabilityHold: true,
    hardOut: false, externalSearchStatus: 'pending' },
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
  { gsis_id: 'review1', team: 'ATL', season: 2026, week: 15, status: 'ACT', full_name: 'Review Hold Player' },
  { gsis_id: 'doubtful1', team: 'TB', season: 2026, week: 15, status: 'ACT', full_name: 'Player Doubtful' },
  { gsis_id: 'ina1', team: 'ATL', season: 2026, week: 15, status: 'INA', full_name: 'Player Inactive Roster' },
];
const applied = Gameday.applyOfficialInactiveReport({ audits, rosterRows, report,
  game: { week: 15, homeTeam: 'TB', awayTeam: 'ATL' }, kickoffIso });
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
  html: incomplete, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, discoveryPublishedAt,
}).ok, false, 'a short list cannot be treated as a complete official report');

assert.equal(Gameday.parseOfficialInactiveReport({
  html, finalUrl: 'https://example.com/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt,
}).reason, 'not_official_nfl_host');

assert.equal(Gameday.parseOfficialInactiveReport({
  html, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, discoveryPublishedAt,
  fetchedAt: '2026-12-17T23:16:00.000Z',
}).reason, 'not_fetched_before_kickoff');

const oldPublisherDateHtml = html.replace(publisherPublishedAt, '2025-12-17T21:30:00.000Z');
assert.equal(Gameday.parseOfficialInactiveReport({
  html: oldPublisherDateHtml, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, discoveryPublishedAt,
}).reason, 'not_a_2026_published_before_kickoff_report');

const afterRetrievalHtml = html.replace(publisherPublishedAt, '2026-12-17T23:16:00.000Z');
assert.equal(Gameday.parseOfficialInactiveReport({
  html: afterRetrievalHtml, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, discoveryPublishedAt,
}).reason, 'publisher_timestamp_after_retrieval');

const missingPublisherTimestampHtml = html.replace('<meta property="article:published_time" content="' + publisherPublishedAt + '">', '');
assert.equal(Gameday.parseOfficialInactiveReport({
  html: missingPublisherTimestampHtml, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, discoveryPublishedAt,
}).reason, 'missing_or_invalid_publisher_timestamp');

const eventTimeOnlyHtml = html
  .replace('<meta property="article:published_time" content="' + publisherPublishedAt + '">', '')
  .replace('</head>', '<time datetime="' + publisherPublishedAt + '">Game day</time></head>');
assert.equal(Gameday.parseOfficialInactiveReport({
  html: eventTimeOnlyHtml, finalUrl: 'https://www.nfl.com/news/week-15-inactives',
  week: 15, homeTeam: 'TB', awayTeam: 'ATL', kickoffIso, fetchedAt, discoveryPublishedAt,
}).reason, 'missing_or_invalid_publisher_timestamp',
'generic event time must not be mistaken for the publisher publication timestamp');

assert.equal(Gameday.canonicalTeam('LA'), 'LAR');
assert.equal(Gameday.canonicalTeam('JAC'), 'JAX');

async function verifyGameDaySearchLogSeparatesPublisherAndDiscoveryTimes() {
  const now = Date.now();
  const kickoff = new Date(now + 30 * 60 * 1000).toISOString();
  const publisherTime = new Date(now - 10 * 60 * 1000).toISOString();
  const discoveryTime = new Date(Math.floor((now - 5 * 60 * 1000) / 1000) * 1000).toISOString();
  const rss = `<rss><channel><item>
    <title>Falcons vs. Buccaneers Week 15 inactives</title>
    <link>https://www.nfl.com/news/week-15-inactives</link>
    <pubDate>${new Date(discoveryTime).toUTCString()}</pubDate>
    <source>nfl.com</source>
  </item></channel></rss>`;
  const dynamicHtml = String.fromCharCode(0xFEFF) + html.replace(publisherPublishedAt, publisherTime);
  const dynamicBytes = Buffer.from(dynamicHtml, 'utf8');
  const exactArrayBuffer = dynamicBytes.buffer.slice(dynamicBytes.byteOffset, dynamicBytes.byteOffset + dynamicBytes.byteLength);
  let fetchCount = 0;
  const fetchImpl = async url => {
    fetchCount += 1;
    if (fetchCount === 1) return { ok: true, text: async () => rss };
    return { ok: true, url: 'https://www.nfl.com/news/week-15-inactives', arrayBuffer: async () => exactArrayBuffer };
  };
  const gameId = 'game-day-search-log-provenance-' + now;
  const result = await Gameday.resolveGameDayAvailability({
    game: { game_id: gameId, home_team: 'TB', away_team: 'ATL' },
    week: 15, audits: [], rosterRows: [], kickoffIso: kickoff, now, fetchImpl,
  });
  assert.equal(result.searched, true);
  assert.equal(result.cached, false);
  const log = Gaps.state.searchLog.find(row => row.gameId === gameId && row.accepted);
  assert.ok(log);
  assert.equal(log.sources[0].report.sourceSha256, crypto.createHash('sha256').update(dynamicBytes).digest('hex'),
    'the archived source digest must cover the exact original HTML response bytes, including a UTF-8 BOM');
  assert.equal(log.publishedAt, publisherTime,
    'the search log publisher timestamp must come from the fetched NFL.com page');
  assert.equal(log.discoveryProvider, 'google_news_rss');
  assert.equal(log.discoveryQuery, log.query.split(' poll-slot:')[0]);
  assert.equal(log.discoveredAt, new Date(now).toISOString());
  assert.equal(log.discoveryPublishedAt, discoveryTime,
    'the Google News RSS publication timestamp must remain separate');
}

verifyGameDaySearchLogSeparatesPublisherAndDiscoveryTimes()
  .then(() => console.log('PASS official NFL game-day inactive verification and active-roster complement tests'))
  .catch(error => { console.error(error); process.exitCode = 1; });
