'use strict';
const assert = require('node:assert/strict');
const ESPN = require('./espn-injuries');

const payload = {
  timestamp: '2026-12-17T23:50:00Z',
  season: { year: 2026 },
  injuries: [
    { id: '25', displayName: 'San Francisco 49ers', injuries: [
      { id: '999', status: 'Active', date: '2026-12-17T23:49Z',
        athlete: { id: '4241389', displayName: 'Mike Evans', position: { abbreviation: 'WR' },
          team: { abbreviation: 'SF' }, links: [{ rel: ['playercard'], href: 'https://www.espn.com/nfl/player/_/id/4241389' }] },
        shortComment: 'Active for Thursday.', longComment: 'Long source note.' },
      { id: '998', status: 'Out', date: '2026-12-17T23:50Z',
        athlete: { id: '555', displayName: 'Tre Test', position: { abbreviation: 'WR' }, team: { abbreviation: 'SF' } },
        type: { description: 'Back' }, details: { type: 'Back' }, shortComment: 'Inactive.' },
    ] },
    ...ESPN.TEAM_ABBREVIATIONS.filter(team => team !== 'SF').map((team, index) => ({
      id: String(index + 1), abbreviation: team, displayName: team, injuries: [],
    })),
  ],
};
const feed = ESPN.normalizeInjuriesPayload(payload, { fetchedAt: '2026-12-17T23:55:00Z', season: 2026, contentFetched: true, sourceContentSha256: 'a'.repeat(64) });
assert.equal(feed.teamCount, 32);
assert.equal(feed.contentFetched, true);
assert.equal(feed.contentSha256, 'a'.repeat(64));
assert.equal(ESPN.findPlayerInjury({ feed: { ...feed, contentFetched: false }, team: 'SF', name: 'Mike Evans' }).status, 'unverified_source_content');
assert.equal(feed.injuryCount, 2);
assert.equal(feed.feedTimestamp, '2026-12-17T23:50:00.000Z');
const sparseFeed = ESPN.normalizeInjuriesPayload({ timestamp: payload.timestamp, season: payload.season, injuries: [payload.injuries[0]] }, { fetchedAt: '2026-12-17T23:55:00Z', season: 2026, contentFetched: true, sourceContentSha256: 'b'.repeat(64) });
assert.equal(sparseFeed.teamCount, 32, 'the league-wide ESPN feed is expanded to explicit team coverage');
assert.equal(sparseFeed.teams.find(team => team.abbreviation === 'LAC').coverageStatus, 'no_reported_injury_entries');
assert.equal(sparseFeed.sourceUrl, ESPN.SOURCE_URL);
assert.equal(ESPN.findPlayerInjury({ feed, team: 'SF', name: 'Mike Evans', espnId: '4241389' }).match, 'espn_id');
assert.equal(ESPN.findPlayerInjury({ feed, team: 'SF', name: 'Mike Evans', espnId: '4241389' }).injury.statusCategory, 'active');
assert.equal(ESPN.findPlayerInjury({ feed, team: 'SF', name: 'Tre Test' }).injury.statusCategory, 'out');
assert.equal(ESPN.findPlayerInjury({ feed, team: 'SF', name: 'Not Listed' }).status, 'not_listed');
assert.equal(ESPN.findPlayerInjury({ feed, team: 'LAC', name: 'Not Listed' }).status, 'not_listed');
assert.equal(ESPN.findPlayerInjury({ feed, team: 'SF', name: 'Mike Evans', espnId: '4241389', kickoffIso: '2026-12-17T23:45:00Z' }).status, 'post_kickoff_feed', 'post-kickoff ESPN data cannot be used as pregame evidence');
const PlayerAudit = require('./player-audit');
const audit = PlayerAudit.auditPlayer({ player: { gsis_id: 'gsis-mike', full_name: 'Mike Evans', team: 'SF', position: 'WR' },
  studyPlayer: null, injuriesRows: [], rosterRows: [], week: 15, kickoffIso: '2026-12-18T01:00:00Z',
  espnInjuriesFeed: feed, playersByGsis: { 'gsis-mike': { espn_id: '4241389' } } });
assert.equal(audit.espnInjury.status, 'matched');
assert.equal(audit.espnInjury.match, 'espn_id');
assert.equal(audit.espnInjury.injury.status, 'Active');
assert.equal(audit.injury.status, 'unknown', 'ESPN evidence must not silently replace the existing official injury adjudication');
assert.throws(() => ESPN.normalizeInjuriesPayload(payload, { season: 2025 }), /season mismatch/);
assert.throws(() => ESPN.normalizeInjuriesPayload({ season: { year: 2026 }, injuries: [] }), /timestamp/);
console.log('PASS ESPN NFL injury feed normalization, identity matching, and season guards');
