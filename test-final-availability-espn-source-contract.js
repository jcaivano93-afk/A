'use strict';
const assert = require('node:assert/strict');
const ESPN = require('./espn-injuries');

const now = Date.parse('2026-12-19T16:00:00.000Z');
const kickoffIso = '2026-12-19T17:00:00.000Z';
function makeFeed(overrides = {}) {
  const teams = ESPN.TEAM_ABBREVIATIONS.map((abbreviation, index) => ({
    teamId: String(index + 1), abbreviation, displayName: abbreviation,
    count: 0, injuries: [], coverageStatus: 'no_reported_injury_entries',
  }));
  return {
    source: 'ESPN NFL injuries API', sourceUrl: ESPN.SOURCE_URL, season: 2026,
    feedTimestamp: '2026-12-19T15:55:00.000Z', fetchedAt: '2026-12-19T15:58:00.000Z',
    teamCount: 32, injuryCount: 0, teams, ...overrides,
  };
}
function validate(feed, extra = {}) {
  return ESPN.validateFinalAvailabilityFeed(feed, {
    targetWeek: 16, kickoffIso, now, maxAgeHours: 1, ...extra,
  });
}
assert.equal(validate(makeFeed()).validated, true);
assert.equal(validate(makeFeed()).source, 'ESPN NFL injuries API');
const identityFeed = makeFeed({ teams: makeFeed().teams.map(team => team.abbreviation === 'TB'
  ? { ...team, count: 1, injuries: [{ athleteId: 'espn-123', team: 'TB', name: 'Test Player', status: 'Active', statusCategory: 'active' }] }
  : team), injuryCount: 1 });
const match = ESPN.findPlayerInjury({ feed: identityFeed, team: 'TB', name: 'Test Player', espnId: 'espn-123', kickoffIso });
const verifiedIdentity = ESPN.verifyFinalPlayerIdentity({
  player: { gsis_id: 'gsis-123', espn_id: 'espn-123', team: 'TB', full_name: 'Test Player' },
  espnMatch: match,
});
assert.equal(verifiedIdentity.verified, true,
  'final identity requires the ESPN athlete ID, team, and normalized player name to agree');
assert.equal(ESPN.verifyFinalPlayerIdentity({
  player: { gsis_id: 'gsis-123', espn_id: 'espn-123', team: 'NO', full_name: 'Test Player' },
  espnMatch: match,
}).verified, false, 'a conflicting team identity must fail closed');
assert.equal(ESPN.verifyFinalPlayerIdentity({
  player: { gsis_id: 'gsis-123', espn_id: 'espn-999', team: 'TB', full_name: 'Test Player' },
  espnMatch: match,
}).verified, false, 'a conflicting ESPN athlete ID must fail closed');
assert.equal(ESPN.verifyFinalPlayerIdentity({
  player: { gsis_id: 'gsis-123', espn_id: 'espn-123', team: 'TB', full_name: 'Different Player' },
  espnMatch: match,
}).verified, false, 'a conflicting player name must fail closed');
assert.throws(() => validate(makeFeed({ fetchedAt: '2026-12-19T14:00:00.000Z' })), /stale/i);
assert.throws(() => validate(makeFeed({ feedTimestamp: '2026-12-19T14:00:00.000Z' })), /stale/i);
assert.throws(() => validate(makeFeed({ feedTimestamp: '2026-12-19T17:01:00.000Z' })), /kickoff/i);
assert.throws(() => validate(makeFeed({ fetchedAt: '2026-12-19T17:01:00.000Z' })), /kickoff/i);
assert.throws(() => validate(makeFeed({ season: 2025 })), /season/i);
assert.throws(() => validate(makeFeed({ teamCount: 31 })), /32|coverage/i);
assert.throws(() => validate(makeFeed({ teams: makeFeed().teams.slice(1) })), /32|coverage/i);
assert.throws(() => validate(makeFeed({ teams: [...makeFeed().teams.slice(1), makeFeed().teams[1]] })), /duplicate|coverage/i);
assert.throws(() => validate(makeFeed({ sourceUrl: 'https://example.com/injuries' })), /source|ESPN/i);
assert.throws(() => validate(makeFeed(), { targetWeek: 17 }), /week/i);
console.log('PASS final availability ESPN source-contract tests');
