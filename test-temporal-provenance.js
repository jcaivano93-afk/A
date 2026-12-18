'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const G = require('./gaps');
const { URLS, resolveUpstreamProvenance } = require('./fetch-data');

const kickoff = '2026-12-20T18:00:00.000Z';
const before = '2026-12-20T14:00:00.000Z';
const bytes = Buffer.from('release asset bytes');
const digest = crypto.createHash('sha256').update(bytes).digest('hex');
const releaseUrl = 'https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_2026.csv.gz';
const scheduleReleaseUrl = 'https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv.gz';
const originalFetch = global.fetch;

(async () => {
  try {

    // Every required production source currently uses the same GitHub release-asset adapter.
    const expectedReleaseTags = {
      stats_player: 'stats_player', pbp: 'pbp', snap_counts: 'snap_counts',
      schedules: 'schedules', weekly_rosters: 'weekly_rosters',
      depth_charts: 'depth_charts', injuries: 'injuries',
      ftn_charting: 'ftn_charting', players: 'players',
    };
    assert.deepEqual(Object.keys(URLS).sort(), Object.keys(expectedReleaseTags).sort());
    for (const [sourceName, sourceUrl] of Object.entries(URLS)) {
      const match = sourceUrl.match(/^https:\/\/github\.com\/nflverse\/nflverse-data\/releases\/download\/([^/]+)\/(.+)$/);
      assert.ok(match, `${sourceName} must use the verified GitHub release-asset adapter`);
      assert.equal(match[1], expectedReleaseTags[sourceName], `${sourceName} release tag`);
      assert.equal(decodeURIComponent(match[2]), new URL(sourceUrl).pathname.split('/').pop(), `${sourceName} asset filename`);
    }

    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        html_url: 'https://github.com/nflverse/nflverse-data/releases/tag/stats_player',
        tag_name: 'stats_player',
        published_at: before,
        immutable: false,
        assets: [{
          id: 123, name: 'stats_player_week_2026.csv.gz',
          created_at: before, updated_at: before, digest: `sha256:${digest}`,
        }],
      }),
    });
    const verified = await resolveUpstreamProvenance(releaseUrl, 'stats_player_week_2026.csv.gz', digest);
    assert.equal(verified.status, 'verified');
    assert.equal(verified.digestMatches, true);
    assert.equal(verified.upstreamAvailableAt, before);
    assert.equal(verified.assetId, 123);

    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        html_url: 'https://github.com/nflverse/nflverse-data/releases/tag/stats_player',
        tag_name: 'stats_player',
        published_at: before,
        assets: [{
          id: 124, name: 'stats_player_week_2026.csv.gz',
          created_at: before, updated_at: '2026-12-20T19:00:00.000Z', digest: `sha256:${digest}`,
        }],
      }),
    });
    const updatedAfterKickoff = await resolveUpstreamProvenance(releaseUrl, 'stats_player_week_2026.csv.gz', digest);
    assert.equal(updatedAfterKickoff.upstreamAvailableAt, '2026-12-20T19:00:00.000Z');
    assert.equal(updatedAfterKickoff.status, 'verified',
      'provenance identity can be verified even when the cutoff later rejects its timestamp');

    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        published_at: before,
        assets: [{ id: 125, name: 'stats_player_week_2026.csv.gz', created_at: before, updated_at: before, digest: 'sha256:' + '0'.repeat(64) }],
      }),
    });
    const digestMismatch = await resolveUpstreamProvenance(releaseUrl, 'stats_player_week_2026.csv.gz', digest);
    assert.equal(digestMismatch.status, 'unverified');
    assert.equal(digestMismatch.digestMatches, false);

    global.fetch = async () => ({ ok: false, status: 404 });
    const missingRelease = await resolveUpstreamProvenance(releaseUrl, 'stats_player_week_2026.csv.gz', digest);
    assert.equal(missingRelease.status, 'unverified');
    assert.equal(missingRelease.upstreamAvailableAt, null);


    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        html_url: 'https://github.com/nflverse/nflverse-data/releases/tag/schedules',
        tag_name: 'schedules',
        published_at: '2025-10-01T11:19:34.000Z',
        immutable: false,
        assets: [{
          id: 901917996, name: 'games.csv.gz',
          created_at: '2026-12-18T16:16:57.000Z',
          updated_at: '2026-12-18T16:16:58.000Z',
          digest: `sha256:${digest}`,
        }],
      }),
    });
    const scheduleAsset = await resolveUpstreamProvenance(scheduleReleaseUrl, 'games.csv.gz', digest);
    assert.equal(scheduleAsset.status, 'verified');
    assert.equal(scheduleAsset.assetId, 901917996);
    assert.equal(scheduleAsset.upstreamAvailableAt, '2026-12-18T16:16:58.000Z');
    assert.equal(scheduleAsset.digestMatches, true);

    const rawFile = await resolveUpstreamProvenance('https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv', 'games.csv', digest);
    assert.equal(rawFile.status, 'unverified');
    assert.equal(rawFile.upstreamAvailableAt, null);

    const required = ['stats_player','pbp','snap_counts','schedules','weekly_rosters','depth_charts','injuries','ftn_charting','players'];
    const manifest = { ok: true, sources: Object.fromEntries(required.map(name => [name, {
      fetchedAt: '2026-12-20T15:00:00.000Z', upstreamAvailableAt: before,
      contentSha256: digest, upstreamEvidence: { status: 'verified', digestMatches: true },
    }])) };
    assert.equal(G.modelSourceCutoff(manifest, kickoff).sourceAsOfKickoff, true);

    const lateVersion = structuredClone(manifest);
    lateVersion.sources.pbp.upstreamAvailableAt = '2026-12-20T19:00:00.000Z';
    const lateResult = G.modelSourceCutoff(lateVersion, kickoff);
    assert.equal(lateResult.sourceAsOfKickoff, false);
    assert.deepEqual(lateResult.postKickoffOrUnverifiedSources, ['pbp']);

    const rawBranch = structuredClone(manifest);
    rawBranch.sources.schedules.upstreamAvailableAt = null;
    rawBranch.sources.schedules.upstreamEvidence = { status: 'unverified', digestMatches: false };
    const rawResult = G.modelSourceCutoff(rawBranch, kickoff);
    assert.equal(rawResult.sourceAsOfKickoff, false);
    assert.deepEqual(rawResult.postKickoffOrUnverifiedSources, ['schedules']);

    const fetchedLate = structuredClone(manifest);
    fetchedLate.sources.pbp.fetchedAt = '2026-12-20T18:00:00.000Z';
    assert.equal(G.modelSourceCutoff(fetchedLate, kickoff).sourceAsOfKickoff, false);

    const noDigest = structuredClone(manifest);
    noDigest.sources.pbp.upstreamEvidence.digestMatches = null;
    assert.equal(G.modelSourceCutoff(noDigest, kickoff).sourceAsOfKickoff, false);

    console.log('PASS temporal provenance, release asset identity, digest, and fail-closed cutoff tests');
  } finally {
    global.fetch = originalFetch;
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
