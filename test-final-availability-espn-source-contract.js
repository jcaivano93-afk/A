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
