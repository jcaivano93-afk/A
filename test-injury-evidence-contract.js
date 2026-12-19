'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const ESPN = require('./espn-injuries');
const G = require('./gaps');
const { normalizeSourceManifest, buildPregameEvidence, sha256 } = require('./pregame-evidence');

const kickoffIso = '2026-12-20T18:00:00.000Z';
const baseFeed = {
  season: 2026,
  sourceUrl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries',
  feedTimestamp: '2026-12-20T17:59:00.000Z',
  fetchedAt: '2026-12-20T17:59:30.000Z',
  contentFetched: true,
  contentSha256: 'c'.repeat(64),
  teams: [{ abbreviation: 'TB', injuries: [{
    athleteId: '123', name: 'Test Player', status: 'Active', statusCategory: 'active',
  }] }],
};

test('ESPN injury matching fails closed without an original-source content artifact', () => {
  const result = ESPN.findPlayerInjury({
    feed: { ...baseFeed, contentFetched: false, contentSha256: null },
    team: 'TB', name: 'Test Player', espnId: '123', kickoffIso,
  });
  assert.equal(result.status, 'unverified_source_content');
  assert.equal(result.injury, null);
});

test('ESPN injury payload normalization requires and retains the fetched content hash', () => {
  const payload = { season: { year: 2026 }, timestamp: baseFeed.feedTimestamp, injuries: [] };
  assert.throws(() => ESPN.normalizeInjuriesPayload(payload, {
    fetchedAt: baseFeed.fetchedAt, contentFetched: true,
  }), /original-source content artifact/);
  const normalized = ESPN.normalizeInjuriesPayload(payload, {
    fetchedAt: baseFeed.fetchedAt, contentFetched: true, sourceContentSha256: 'd'.repeat(64),
  });
  assert.equal(normalized.contentFetched, true);
  assert.equal(normalized.contentSha256, 'd'.repeat(64));
});

test('ESPN fetch hashes the exact original response bytes, not a decoded text re-encoding', async () => {
  const payload = { season: { year: 2026 }, timestamp: baseFeed.feedTimestamp, injuries: [] };
  const rawBytes = Buffer.from(JSON.stringify(payload) + String.fromCharCode(10), 'utf8');
  const exactArrayBuffer = rawBytes.buffer.slice(
    rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength,
  );
  const feed = await ESPN.fetchFeed({
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => exactArrayBuffer }),
    now: () => new Date(baseFeed.fetchedAt),
    season: 2026,
  });
  assert.equal(feed.contentSha256, crypto.createHash('sha256').update(rawBytes).digest('hex'));
  assert.equal(feed.contentFetched, true);
});

test('ESPN injury evidence fetched after kickoff cannot be treated as pregame', () => {
  const result = ESPN.findPlayerInjury({
    feed: { ...baseFeed, fetchedAt: '2026-12-20T18:01:00.000Z' },
    team: 'TB', name: 'Test Player', espnId: '123', kickoffIso,
  });
  assert.equal(result.status, 'post_kickoff_retrieval');
  assert.equal(result.injury, null);
});

test('ESPN injury evidence from an unapproved publisher URL is rejected', () => {
  const result = ESPN.findPlayerInjury({
    feed: { ...baseFeed, sourceUrl: 'https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries.csv' },
    team: 'TB', name: 'Test Player', espnId: '123', kickoffIso,
  });
  assert.equal(result.status, 'unverified_source_provenance');
  assert.equal(result.injury, null);
});

test('ESPN source publication cannot occur after its retrieval timestamp', () => {
  const result = ESPN.findPlayerInjury({
    feed: { ...baseFeed, feedTimestamp: '2026-12-20T17:59:40.000Z' },
    team: 'TB', name: 'Test Player', espnId: '123', kickoffIso,
  });
  assert.equal(result.status, 'unverified_source_timing');
  assert.equal(result.injury, null);
});

test('ESPN evidence strictly before kickoff can be matched', () => {
  const result = ESPN.findPlayerInjury({
    feed: baseFeed, team: 'TB', name: 'Test Player', espnId: '123', kickoffIso,
  });
  assert.equal(result.status, 'matched');
});

test('ESPN lookups without a kickoff remain available but are explicitly timing-unverified', () => {
  const result = ESPN.findPlayerInjury({
    feed: baseFeed, team: 'TB', name: 'Test Player', espnId: '123',
  });
  assert.equal(result.status, 'matched');
  assert.equal(result.timingStatus, 'unverified_kickoff');
});

test('malformed target kickoff cannot certify ESPN evidence as pregame', () => {
  const result = ESPN.findPlayerInjury({
    feed: baseFeed, team: 'TB', name: 'Test Player', espnId: '123', kickoffIso: 'bad-kickoff',
  });
  assert.equal(result.status, 'unverified_kickoff');
  assert.equal(result.injury, null);
});

test('ESPN evidence exactly at kickoff is retrospective, not pregame', () => {
  const result = ESPN.findPlayerInjury({
    feed: { ...baseFeed, feedTimestamp: kickoffIso, fetchedAt: '2026-12-20T18:00:30.000Z' },
    team: 'TB', name: 'Test Player', espnId: '123', kickoffIso,
  });
  assert.equal(result.status, 'post_kickoff_feed');
});

test('ESPN evidence after kickoff is retrospective, not pregame', () => {
  const result = ESPN.findPlayerInjury({
    feed: { ...baseFeed, feedTimestamp: '2026-12-20T18:00:01.000Z', fetchedAt: '2026-12-20T18:00:30.000Z' },
    team: 'TB', name: 'Test Player', espnId: '123', kickoffIso,
  });
  assert.equal(result.status, 'post_kickoff_feed');
});

test('ESPN source timestamps without an explicit timezone are unverified', () => {
  const feed = { ...baseFeed, feedTimestamp: '2026-12-20T17:59:30.000' };
  const result = ESPN.findPlayerInjury({ feed, team: 'TB', name: 'Test Player', espnId: '123', kickoffIso });
  assert.equal(result.status, 'unverified_feed_timestamp');
  const payload = { season: { year: 2026 }, timestamp: '2026-12-20T17:59:30.000', injuries: [] };
  assert.throws(() => ESPN.normalizeInjuriesPayload(payload, {
    fetchedAt: baseFeed.fetchedAt, contentFetched: true, sourceContentSha256: 'd'.repeat(64),
  }), /valid source timestamp/);
});

test('missing ESPN feed timestamp fails closed instead of matching a player', () => {
  const result = ESPN.findPlayerInjury({
    feed: { ...baseFeed, feedTimestamp: null },
    team: 'TB', name: 'Test Player', espnId: '123', kickoffIso,
  });
  assert.equal(result.status, 'unverified_feed_timestamp');
  assert.equal(result.injury, null);
});

test('malformed ESPN feed timestamp fails closed instead of matching a player', () => {
  const result = ESPN.findPlayerInjury({
    feed: { ...baseFeed, feedTimestamp: 'not-a-timestamp' },
    team: 'TB', name: 'Test Player', espnId: '123', kickoffIso,
  });
  assert.equal(result.status, 'unverified_feed_timestamp');
  assert.equal(result.injury, null);
});

test('normalized source manifest preserves ESPN feed timestamp separately from fetch time', () => {
  const normalized = normalizeSourceManifest({
    season: 2026, ok: true,
    sources: { espn_injuries: {
      fetchedAt: '2026-12-20T17:59:30.000Z',
      feedTimestamp: '2026-12-20T17:59:00.000Z',
      rows: 1, bytes: 100, url: ESPN.SOURCE_URL,
    } },
  });
  assert.equal(normalized.sources.espn_injuries.feedTimestamp, '2026-12-20T17:59:00.000Z');
  assert.notEqual(normalized.sources.espn_injuries.feedTimestamp, normalized.sources.espn_injuries.fetchedAt);
});

test('source manifest fingerprint changes when ESPN source timing changes', () => {
  const source = timestamp => normalizeSourceManifest({
    season: 2026, ok: true,
    sources: { espn_injuries: {
      fetchedAt: '2026-12-20T17:59:30.000Z', feedTimestamp: timestamp,
      rows: 1, bytes: 100, url: ESPN.SOURCE_URL,
    } },
  });
  const first = sha256(Buffer.from(JSON.stringify(source('2026-12-20T17:59:00.000Z'))));
  const second = sha256(Buffer.from(JSON.stringify(source('2026-12-20T18:00:00.000Z'))));
  assert.notEqual(first, second, 'the immutable manifest fingerprint must cover the source timestamp');
});

test('frozen evidence retains both primary and ESPN source decisions for later review', () => {
  const game = { game_id: 'injury-contract-game', week: 15, kickoff_iso: kickoffIso };
  const sourceManifest = {
    season: 2026, ok: true,
    sources: {
      stats_player: { sourceId: 'espn', category: 'player_stats', url: 'https://www.espn.com/nfl/stats/player',
        sourceTimestamp: '2026-12-20T16:59:00.000Z', fetchedAt: '2026-12-20T17:00:00.000Z',
        contentFetched: true, contentSha256: 'a'.repeat(64), rows: 100 },
      pbp: { sourceId: 'nfl_official', category: 'play_by_play', url: 'https://www.nfl.com/stats/player-stats/passing',
        sourceTimestamp: '2026-12-20T16:59:00.000Z', fetchedAt: '2026-12-20T17:00:00.000Z',
        contentFetched: true, contentSha256: 'a'.repeat(64), rows: 100 },
      snap_counts: { sourceId: 'nfl_official', category: 'player_stats', url: 'https://www.nfl.com/stats/player-stats/snap-counts',
        sourceTimestamp: '2026-12-20T16:59:00.000Z', fetchedAt: '2026-12-20T17:00:00.000Z',
        contentFetched: true, contentSha256: 'a'.repeat(64), rows: 100 },
      schedules: { sourceId: 'nfl_official', category: 'schedule', url: 'https://www.nfl.com/schedules',
        sourceTimestamp: '2026-12-20T16:59:00.000Z', fetchedAt: '2026-12-20T17:00:00.000Z',
        contentFetched: true, contentSha256: 'a'.repeat(64), rows: 100 },
      weekly_rosters: { sourceId: 'nfl_official', category: 'player_identity', url: 'https://www.nfl.com/teams/tampa-bay-buccaneers/roster',
        sourceTimestamp: '2026-12-20T16:59:00.000Z', fetchedAt: '2026-12-20T17:00:00.000Z',
        contentFetched: true, contentSha256: 'a'.repeat(64), rows: 100 },
      depth_charts: { sourceId: 'nfl_official', category: 'player_identity', url: 'https://www.nfl.com/teams/tampa-bay-buccaneers/depth-chart',
        sourceTimestamp: '2026-12-20T16:59:00.000Z', fetchedAt: '2026-12-20T17:00:00.000Z',
        contentFetched: true, contentSha256: 'a'.repeat(64), rows: 100 },
      injuries: { sourceId: 'nfl_official', category: 'availability', url: 'https://www.nfl.com/injuries',
        sourceTimestamp: '2026-12-20T16:59:00.000Z', fetchedAt: '2026-12-20T17:00:00.000Z',
        contentFetched: true, contentSha256: 'a'.repeat(64), rows: 100 },
      players: { sourceId: 'espn', category: 'player_identity', url: 'https://www.espn.com/nfl/players',
        sourceTimestamp: '2026-12-20T16:59:00.000Z', fetchedAt: '2026-12-20T17:00:00.000Z',
        contentFetched: true, contentSha256: 'a'.repeat(64), rows: 100 },
      espn_injuries: {
        sourceId: 'espn', category: 'availability', sourceRole: 'corroboration',
        fetchedAt: '2026-12-20T17:59:30.000Z', retrievedAt: '2026-12-20T17:59:30.000Z',
        feedTimestamp: '2026-12-20T17:59:00.000Z',
        rows: 1, bytes: 100, url: ESPN.SOURCE_URL, contentFetched: true, contentSha256: 'b'.repeat(64),
      },
    },
  };
  const cutoffAudit = G.modelSourceCutoff(sourceManifest, kickoffIso);
  assert.equal(cutoffAudit.sourceAsOfKickoff, true,
    'all required primary source fixtures must independently satisfy the pregame cutoff: ' +
      JSON.stringify(cutoffAudit));

  const corroborationOnlyManifest = {
    ...sourceManifest,
    sources: {
      ...sourceManifest.sources,
      injuries: {
        ...sourceManifest.sources.injuries,
        sourceId: 'espn', sourceRole: 'corroboration',
        url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries',
      },
    },
  };
  const corroborationOnlyCutoff = G.modelSourceCutoff(corroborationOnlyManifest, kickoffIso);
  assert.equal(corroborationOnlyCutoff.sourceAsOfKickoff, false,
    'a corroborating-only source cannot satisfy a required primary injury feed');
  assert.ok(corroborationOnlyCutoff.ineligibleRoleSources.includes('injuries'));
  const manifestHash = sha256(Buffer.from(JSON.stringify(normalizeSourceManifest(sourceManifest, { kickoffIso }))));
  const sourceHash = 'b'.repeat(64);
  const sourceArchiveRef = {
    sha256: sourceHash, bytes: 123,
    pathname: `gridiron-edge/pregame-source/${sourceHash}.tar.gz`,
    sourceManifestSha256: manifestHash,
  };
  const study = { players: {}, pregameCutoff: {
    targetGameId: game.game_id, targetKickoffIso: kickoffIso,
    sourceAsOfKickoff: true, eligibleGameIds: [], sourceManifest,
  } };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ge-injury-contract-'));
  try {
    const primaryDecision = { source: 'primary_injury_source', status: 'out', sourceTimestamp: '2026-12-20T17:40:00.000Z' };
    const espnDecision = { source: 'ESPN', status: 'active', feedTimestamp: '2026-12-20T17:59:00.000Z' };
    const archive = buildPregameEvidence({
      gameId: game.game_id, game,
      targetContext: { study, scheduleByGame: {}, stats: [], pbp: [], snapsByGame: {} },
      targetStudy: study, sourceArchiveRef, outputDir: dir,
      audits: [{ gsis_id: 'p1', injury: primaryDecision, espnInjury: espnDecision, reviewRequired: true }],
    });
    const file = path.join(dir, encodeURIComponent(game.game_id), archive.sha256 + '.json.gz');
    const payload = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
    const audit = payload.decision.playerAudits[0];
    assert.equal(payload.sourceManifest.sources.espn_injuries.feedTimestamp, '2026-12-20T17:59:00.000Z');
    assert.equal(payload.sourceManifest.sources.espn_injuries.fetchedAt, '2026-12-20T17:59:30.000Z');
    assert.deepEqual(audit.injury, primaryDecision);
    assert.deepEqual(audit.espnInjury, espnDecision);
    assert.equal(audit.reviewRequired, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
