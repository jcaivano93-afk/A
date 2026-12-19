'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSourceManifest } = require('./pregame-evidence');

const kickoffIso = '2026-12-20T18:00:00.000Z';
const pregameIso = '2026-12-20T17:55:00.000Z';
const postKickoffIso = '2026-12-20T18:05:00.000Z';
const hash = 'a'.repeat(64);

function registry() {
  let api;
  try {
    api = require('./source-registry');
  } catch (error) {
    if (error && error.code === 'MODULE_NOT_FOUND' &&
        String(error.message).includes('./source-registry')) {
      assert.fail('source-registry.js must implement the unified evidence registry contract');
    }
    throw error;
  }
  assert.ok(api && typeof api === 'object',
    'source-registry.js must export the unified evidence registry API');
  return api;
}

function evidence(sourceId, category, rawValue, overrides = {}) {
  const defaults = {
    sourceId,
    category,
    sourceUrl: sourceId === 'espn'
      ? 'https://www.espn.com/nfl/player/_/id/1/player'
      : sourceId === 'nfl_official'
        ? 'https://www.nfl.com/news/week-15-inactives'
        : sourceId === 'noaa_nws'
          ? 'https://www.weather.gov/tbw/forecast'
          : sourceId === 'sportsbook_direct'
            ? 'https://sportsbook.draftkings.com/sports/football/nfl'
            : 'https://www.example.com/evidence',
    rawValue,
    sourceTimestamp: pregameIso,
    retrievedAt: pregameIso,
    contentFetched: true,
    contentSha256: hash,
    operator: sourceId === 'sportsbook_direct' ? 'DraftKings' : null,
    sourceGroup: sourceId,
  };
  return { ...defaults, ...overrides };
}

function normalize(api, record, kickoff = kickoffIso, context = {}) {
  return api.normalizeEvidenceRecord(record, { kickoffIso: kickoff, ...context });
}

test('source policies are explicit and differ by evidence category', () => {
  const api = registry();
  const identity = api.getSourcePolicy('player_identity');
  const availability = api.getSourcePolicy('availability');
  const weather = api.getSourcePolicy('weather');
  const market = api.getSourcePolicy('market');
  assert.equal(api.SOURCE_REGISTRY_VERSION, 1);
  assert.equal(api.SOURCE_POLICY_VERSION, 2,
    'changing category trust roles must increment the immutable policy version');
  assert.equal(identity.policyVersion, api.SOURCE_POLICY_VERSION);

  assert.ok(identity.primarySources.includes('espn'));
  assert.ok(identity.primarySources.includes('nfl_official'));
  assert.ok(identity.primarySources.includes('team_official'));
  assert.equal(identity.corroboratingSources.length, 0);
  assert.ok(availability.primarySources.includes('nfl_official'));
  assert.ok(availability.primarySources.includes('team_official'));
  assert.ok(availability.corroboratingSources.includes('espn'));
  assert.ok(weather.primarySources.includes('noaa_nws'));
  assert.ok(market.primarySources.includes('sportsbook_direct'));
  assert.equal(market.directProviderRequired, true);
  assert.notDeepEqual(identity.primarySources, availability.primarySources,
    'one provider must not be treated as the primary source for every category');
  assert.equal(Object.isFrozen(api.SOURCE_POLICIES.availability), true);
  assert.equal(Object.isFrozen(api.SOURCE_POLICIES.availability.primarySources), true,
    'callers must not be able to mutate the trust policy at runtime');

  for (const category of ['player_identity', 'availability', 'schedule', 'player_stats',
    'play_by_play', 'defense_allowance', 'weather', 'market']) {
    const policy = api.getSourcePolicy(category);
    assert.ok(Array.isArray(policy.primarySources) && policy.primarySources.length > 0,
      category + ' must declare at least one category-approved primary source');
    assert.ok(Array.isArray(policy.corroboratingSources),
      category + ' must declare its corroboration policy explicitly');
    assert.ok(Array.isArray(policy.fallbackSources),
      category + ' must declare its fallback policy explicitly');
    assert.ok(Array.isArray(policy.discoveryProviders),
      category + ' must declare discovery providers separately from factual sources');
    assert.ok(policy.discoveryProviders.includes('google_search'));
    assert.ok(policy.discoveryProviders.includes('google_news_rss'));
    assert.equal(policy.primarySources.includes('google_search'), false);
    assert.equal(policy.corroboratingSources.includes('google_search'), false);
    assert.equal(policy.fallbackSources.includes('google_search'), false);
  }
});

test('Google search is discovery-only and never a trusted factual source', () => {
  const api = registry();
  for (const category of ['player_identity', 'availability', 'schedule', 'player_stats',
    'play_by_play', 'defense_allowance', 'weather', 'market']) {
    const policy = api.getSourcePolicy(category);
    assert.ok(policy.discoveryProviders.includes('google_search'));
    assert.equal(api.isTrustedSource(category, 'google_search',
      'https://news.google.com/rss/search?q=nfl'), false);
  }
});

test('nflverse is excluded from trusted evidence in every category', () => {
  const api = registry();
  for (const category of ['player_identity', 'availability', 'schedule', 'player_stats',
    'play_by_play', 'defense_allowance', 'weather', 'market']) {
    assert.equal(api.isTrustedSource(category, 'nflverse',
      'https://github.com/nflverse/nflverse-data/releases/download/players/players.csv.gz'), false);
  }
});

test('provider identity must match the actual source URL domain', () => {
  const api = registry();
  assert.equal(api.isTrustedSource('player_identity', 'espn',
    'https://www.espn.com/nfl/player/_/id/1/player'), true);
  assert.equal(api.isTrustedSource('player_identity', 'espn',
    'https://github.com/nflverse/nflverse-data/players.csv.gz'), false);
  assert.equal(api.isTrustedSource('availability', 'nfl_official',
    'https://not-nfl.com/inactives'), false);
});

test('a claimed provider label cannot override the actual publisher URL', () => {
  const api = registry();
  const record = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    sourceUrl: 'https://github.com/nflverse/nflverse-data/releases/download/players/players.csv.gz',
  }));
  assert.equal(record.reportedSourceId, 'espn');
  assert.equal(record.sourceId, 'nflverse');
  assert.equal(record.trustStatus, 'excluded');
  assert.equal(record.pregameEligible, false);
});

test('provider detection normalizes www subdomains before classifying official team sources', () => {
  const api = registry();
  assert.equal(api.inferSourceIdFromUrl('https://www.buccaneers.com/news/player-availability'), 'team_official');
  assert.equal(api.inferSourceIdFromUrl('https://buccaneers.com/news/player-availability'), 'team_official');
  assert.equal(api.inferSourceIdFromUrl('https://www.nfl.com/news/inactives'), 'nfl_official');
});

test('unknown publisher URLs cannot inherit a caller-claimed provider identity', () => {
  const api = registry();
  const record = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    sourceUrl: 'https://spoofed.example/player/profile',
  }));
  assert.equal(record.sourceId, 'unknown');
  assert.equal(record.reportedSourceId, 'espn');
  assert.equal(record.trustStatus, 'untrusted');
  assert.equal(record.pregameEligible, false);
});

test('official team evidence must use the verified domain for the claimed club', () => {
  const api = registry();
  assert.equal(api.isTrustedSource('availability', 'team_official',
    'https://www.buccaneers.com/news/player-availability', { targetTeamCode: 'TB' }), true);
  assert.equal(api.isTrustedSource('availability', 'team_official',
    'https://www.buccaneers.com/news/player-availability'), false,
    'a team domain without a target-team identity is not scoped evidence');
  assert.equal(api.isTrustedSource('availability', 'team_official',
    'https://www.buccaneers.com.evil.example/news/player-availability', { targetTeamCode: 'TB' }), false);
});

test('official team evidence must match the target team, not merely any official team domain', () => {
  const api = registry();
  const wrongTeam = normalize(api, evidence('team_official', 'availability', {
    status: 'active',
  }, {
    sourceUrl: 'https://www.packers.com/news/player-availability',
    teamCode: 'GB',
  }), kickoffIso, { targetTeamCode: 'TB' });
  assert.equal(wrongTeam.scopeStatus, 'mismatch');
  assert.equal(wrongTeam.pregameEligible, false);
});

test('team-official evidence cannot pass reconciliation without matching target-team scope', () => {
  const api = registry();
  const wrongTeam = api.reconcileEvidence({
    category: 'availability', kickoffIso, targetTeamCode: 'TB',
    records: [evidence('team_official', 'availability', { status: 'active' }, {
      sourceUrl: 'https://www.packers.com/news/player-availability',
      teamCode: 'GB',
    })],
  });
  assert.equal(wrongTeam.status, 'insufficient_evidence');
  assert.equal(wrongTeam.records[0].scopeStatus, 'mismatch');
  assert.equal(wrongTeam.records[0].pregameEligible, false);

  const missingTeam = normalize(api, evidence('team_official', 'availability', { status: 'active' }, {
    sourceUrl: 'https://www.buccaneers.com/news/player-availability',
  }));
  assert.equal(missingTeam.scopeStatus, 'mismatch');
  assert.equal(missingTeam.trustStatus, 'untrusted');
  assert.equal(missingTeam.pregameEligible, false);
});

test('legacy data-fetch manifest URLs are classified as untrusted nflverse sources', () => {
  const sourceNames = [
    'stats_player', 'pbp', 'snap_counts', 'schedules', 'weekly_rosters',
    'depth_charts', 'injuries', 'ftn_charting', 'players',
  ];
  const manifest = normalizeSourceManifest({
    season: 2026,
    ok: true,
    sources: Object.fromEntries(sourceNames.map(name => [name, {
      url: name === 'schedules'
        ? 'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv'
        : 'https://github.com/nflverse/nflverse-data/releases/download/' + name + '/dataset.csv.gz',
      fetchedAt: pregameIso,
      rows: 100,
      bytes: 4096,
    }])),
  });
  for (const name of sourceNames) {
    const source = manifest.sources[name];
    assert.equal(source.sourceId, 'nflverse', name + ' must derive provider identity from its URL');
    assert.equal(source.trustStatus, 'excluded', name + ' must not become trusted from fetchedAt alone');
    assert.equal(source.pregameEligible, false, name + ' cannot be pregame evidence from an excluded provider');
    assert.equal(source.sourceTimestamp, null, name + ' must not relabel retrieval time as source time');
    assert.equal(source.retrievedAt, pregameIso);
  }
});

test('model cutoff rejects legacy nflverse feeds even when their retrievals predate kickoff', () => {
  const G = require('./gaps');
  const requiredSourceNames = [
    'stats_player', 'pbp', 'snap_counts', 'schedules',
    'weekly_rosters', 'depth_charts', 'injuries', 'players',
  ];
  const sourceNames = [...requiredSourceNames, 'ftn_charting'];
  const manifest = {
    ok: true,
    sources: Object.fromEntries(sourceNames.map(name => [name, {
      url: name === 'schedules'
        ? 'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv'
        : 'https://github.com/nflverse/nflverse-data/releases/download/' + name + '/dataset.csv.gz',
      fetchedAt: pregameIso,
      rows: 100,
      bytes: 4096,
    }])),
  };
  const cutoff = G.modelSourceCutoff(manifest, kickoffIso);
  assert.equal(cutoff.sourceAsOfKickoff, false,
    'a pre-kickoff retrieval timestamp cannot make an excluded provider trusted');
  assert.deepEqual(cutoff.postKickoffOrUnverifiedSources, requiredSourceNames);
  assert.deepEqual(cutoff.excludedSources, requiredSourceNames);
  assert.deepEqual(cutoff.optionalUntrustedSources, ['ftn_charting']);
  assert.equal(G.isSourcePregameEligible(manifest.sources.ftn_charting, {
    category: 'defense_allowance', kickoffIso,
  }), false, 'untrusted optional charting rows must not enter matchup analysis');
});

test('injury refresh validation rejects excluded nflverse evidence before accepting its freshness', () => {
  const G = require('./gaps');
  const result = {
    ok: true, validated: true, source: 'nflverse injuries',
    url: 'https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_2026.csv.gz',
    fetchedAt: pregameIso, rows: 1200, targetWeek: 15,
    rosterSource: 'nflverse weekly_rosters',
    rosterUrl: 'https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_2026.csv.gz',
    rosterFetchedAt: pregameIso, rosterRows: 1800,
    targetTeams: ['TB', 'NO'], teamCoverage: { TB: 90, NO: 90 },
  };
  assert.throws(() => G.validateRefreshEvidence(result, {
    kickoffIso, targetWeek: 15, now: Date.parse('2026-12-20T17:00:00.000Z'),
  }), /untrusted|excluded|approved source/i);
});

test('normalized source manifests preserve category, role, domain, discovery and verification provenance', () => {
  const api = registry();
  const manifest = normalizeSourceManifest({
    season: 2026, ok: true,
    sources: {
      espn_injuries: {
        sourceId: 'espn', category: 'availability', sourceRole: 'corroboration',
        url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries',
        domain: 'site.api.espn.com',
        sourceTimestamp: pregameIso, feedTimestamp: pregameIso,
        fetchedAt: postKickoffIso, retrievedAt: postKickoffIso,
        discoveryProvider: 'google_search', discoveryQuery: 'NFL injury report',
        discoveredAt: pregameIso, verificationStatus: 'verified', contentFetched: true,
        contentSha256: hash, sourceGroup: 'espn',
        corroboration: [{ sourceId: 'nfl_official', sourceUrl: 'https://www.nfl.com/news/injury-report' }],
        conflicts: [{ sourceId: 'team_official', value: 'out' }],
      },
    },
  });
  const source = manifest.sources.espn_injuries;
  assert.equal(manifest.registryVersion, api.SOURCE_REGISTRY_VERSION);
  assert.equal(source.sourceId, 'espn');
  assert.equal(source.category, 'availability');
  assert.equal(source.sourceRole, 'corroboration');
  assert.equal(source.sourceTimestamp, pregameIso);
  assert.equal(source.retrievedAt, postKickoffIso);
  assert.equal(source.discoveryProvider, 'google_search');
  assert.equal(source.verificationStatus, 'verified');
  assert.equal(source.contentSha256, hash);
  assert.equal(source.corroboration.length, 1);
  assert.equal(source.conflicts.length, 1);
  assert.deepEqual(normalizeSourceManifest(manifest), manifest,
    'normalizing a source manifest twice must preserve its canonical identity and fingerprint');

  const metadataOnly = normalizeSourceManifest({
    ok: true, sources: { espn_injuries: {
      sourceId: 'espn', category: 'availability', sourceRole: 'corroboration',
      url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries',
      sourceTimestamp: pregameIso, retrievedAt: pregameIso,
      verificationStatus: 'verified', contentSha256: hash,
    } },
  });
  assert.equal(metadataOnly.sources.espn_injuries.verificationStatus, 'unverified',
    'a claimed verified label and hash do not prove that the original source content was fetched');
  assert.equal(metadataOnly.sources.espn_injuries.pregameEligible, false);
});

test('manifest publisher domain and claimed provider metadata cannot override the actual URL', () => {
  const manifest = normalizeSourceManifest({
    season: 2026, ok: true,
    sources: {
      espn_injuries: {
        sourceId: 'espn', category: 'availability', sourceRole: 'corroboration',
        url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries',
        domain: 'spoofed.example', sourceTimestamp: pregameIso,
        retrievedAt: pregameIso, contentFetched: true, contentSha256: hash,
      },
    },
  });
  const source = manifest.sources.espn_injuries;
  assert.equal(source.sourceId, 'espn');
  assert.equal(source.sourceDomain, 'site.api.espn.com');
  assert.equal(source.domain, 'site.api.espn.com',
    'the canonical domain must be derived from the actual publisher URL');
  assert.equal(source.reportedDomain, 'spoofed.example',
    'a supplied domain label may be retained for audit but cannot replace the verified host');
  assert.equal(source.reportedSourceId, 'espn');
  assert.equal(source.reportedSourceRole, 'corroboration');
  assert.deepEqual(normalizeSourceManifest(manifest), manifest,
    'normalizing an already normalized manifest must be idempotent for stable archive fingerprints');
});

test('unapproved discovery providers cannot qualify otherwise valid publisher evidence', () => {
  const api = registry();
  const record = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    discoveryProvider: 'unapproved_search_vendor',
    discoveryQuery: 'Player A official roster',
    discoveredAt: '2026-12-20T17:54:30.000Z',
    discoveryPublishedAt: '2026-12-20T17:54:00.000Z',
  }));
  assert.equal(record.discoveryTimingStatus, 'unapproved_discovery_provider');
  assert.equal(record.pregameEligible, false);
});

test('discovery metadata must itself be available before retrieval and kickoff', () => {
  const api = registry();
  const valid = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    discoveryProvider: 'google_news_rss', discoveryQuery: 'site:espn.com Player A',
    discoveredAt: '2026-12-20T17:54:30.000Z',
    discoveryPublishedAt: '2026-12-20T17:54:00.000Z',
  }));
  assert.equal(valid.discoveryTimingStatus, 'pregame_discovered');
  assert.equal(valid.pregameEligible, true);

  const noAggregatorPublishTime = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    discoveryProvider: 'google_news_rss', discoveryQuery: 'site:espn.com Player A',
    discoveredAt: '2026-12-20T17:54:30.000Z', publishedAt: pregameIso,
  }));
  assert.equal(noAggregatorPublishTime.discoveryPublishedAt, null,
    'publisher publication time must not be substituted for the discovery provider publication time');
  assert.equal(noAggregatorPublishTime.pregameEligible, true);

  const missing = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    discoveryProvider: 'google_news_rss', discoveryQuery: 'site:espn.com Player A',
  }));
  assert.equal(missing.discoveryTimingStatus, 'unverified_discovery');
  assert.equal(missing.pregameEligible, false);

  const afterRetrieval = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    discoveryProvider: 'google_news_rss', discoveryQuery: 'site:espn.com Player A',
    retrievedAt: '2026-12-20T17:54:30.000Z',
    discoveredAt: '2026-12-20T17:59:30.000Z',
  }));
  assert.equal(afterRetrieval.discoveryTimingStatus, 'discovery_after_retrieval');
  assert.equal(afterRetrieval.pregameEligible, false);
});

test('source timestamp and retrieval timestamp remain distinct and are never substituted', () => {
  const api = registry();
  const record = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    sourceTimestamp: pregameIso,
    retrievedAt: postKickoffIso,
  }));
  assert.equal(record.sourceTimestamp, pregameIso);
  assert.equal(record.retrievedAt, postKickoffIso);
  assert.equal(record.sourceTimingStatus, 'pre_kickoff');
  assert.equal(record.availableAtCutoff, false);
  assert.equal(record.pregameEligible, false,
    'a page first retrieved after kickoff cannot be used in a blind prospective decision');

  const impossibleOrdering = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    sourceTimestamp: '2026-12-20T17:58:00.000Z',
    retrievedAt: pregameIso,
  }));
  assert.equal(impossibleOrdering.sourceTimingStatus, 'pre_kickoff');
  assert.equal(impossibleOrdering.availableAtCutoff, true);
  assert.equal(impossibleOrdering.sourcePrecedesRetrieval, false);
  assert.equal(impossibleOrdering.pregameEligible, false,
    'a source cannot be published after the retrieval that supposedly obtained it');
});

test('provider-specific ESPN feed timestamps map to source time without replacing retrieval time', () => {
  const api = registry();
  const record = normalize(api, evidence('espn', 'availability', { status: 'questionable' }, {
    sourceTimestamp: null,
    feedTimestamp: pregameIso,
    retrievedAt: pregameIso,
  }));
  assert.equal(record.sourceTimestamp, pregameIso);
  assert.equal(record.feedTimestamp, pregameIso);
  assert.equal(record.retrievedAt, pregameIso);
  assert.equal(record.pregameEligible, true);
});

test('missing or malformed source timestamps fail closed even when retrieval was pregame', () => {
  const api = registry();
  for (const sourceTimestamp of [null, '', 'not-a-date']) {
    const record = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
      sourceTimestamp, retrievedAt: pregameIso,
    }));
    assert.equal(record.sourceTimingStatus, 'unverified');
    assert.equal(record.pregameEligible, false);
  }
});

test('missing or malformed retrieval timestamps cannot establish pregame availability', () => {
  const api = registry();
  for (const retrievedAt of [null, '', 'not-a-date']) {
    const record = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
      sourceTimestamp: pregameIso, retrievedAt,
    }));
    assert.equal(record.sourceTimingStatus, 'pre_kickoff');
    assert.equal(record.availableAtCutoff, false);
    assert.equal(record.pregameEligible, false);
  }
});

test('source timestamps exactly at or after kickoff are retrospective only', () => {
  const api = registry();
  for (const sourceTimestamp of [kickoffIso, postKickoffIso]) {
    const record = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
      sourceTimestamp, retrievedAt: pregameIso,
    }));
    assert.equal(record.sourceTimingStatus, 'retrospective');
    assert.equal(record.pregameEligible, false);
  }
});

test('strictly pre-kickoff source and retrieval timestamps can qualify only after content verification', () => {
  const api = registry();
  const valid = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }));
  assert.equal(valid.sourceTimingStatus, 'pre_kickoff');
  assert.equal(valid.pregameEligible, true);
  const notFetched = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    contentFetched: false, contentSha256: null,
  }));
  assert.equal(notFetched.pregameEligible, false);
  assert.notEqual(notFetched.verificationStatus, 'verified');

  const explicitlyUnverified = normalize(api, evidence('espn', 'player_identity', { name: 'Player A' }, {
    verificationStatus: 'unverified',
  }));
  assert.equal(explicitlyUnverified.pregameEligible, false,
    'a caller cannot force pregame eligibility by supplying a hash while the evidence remains unverified');
});

test('publisher timestamp extraction rejects generic time elements that may describe an event, not publication', () => {
  const api = registry();
  assert.equal(api.extractPublisherTimestamp('<time datetime="2026-12-20T17:00:00Z">Kickoff</time>'), null);
  assert.equal(api.extractPublisherTimestamp('<time itemprop="datePublished" datetime="2026-12-20T16:00:00Z">Published</time>'),
    '2026-12-20T16:00:00.000Z');
  assert.equal(api.extractPublisherTimestamp('<meta property="article:published_time" content="2026-12-20T15:00:00Z">'),
    '2026-12-20T15:00:00.000Z');
});

test('Google discovery preserves the actual publisher URL but remains unverified until fetched', () => {
  const api = registry();
  const result = api.normalizeSearchDiscovery({
    provider: 'google_search',
    query: 'NFL player availability',
    discoveredAt: pregameIso,
    category: 'availability',
    results: [{
      title: 'Official team availability update',
      url: 'https://www.buccaneers.com/news/player-availability-update',
      snippet: 'Player A is available.',
      publishedAt: pregameIso,
    }],
  });
  assert.equal(result.candidates.length, 1);
  const candidate = result.candidates[0];
  assert.equal(candidate.discoveryProvider, 'google_search');
  assert.equal(candidate.sourceUrl, 'https://www.buccaneers.com/news/player-availability-update');
  assert.equal(candidate.sourceDomain, 'buccaneers.com');
  assert.equal(candidate.discoveryPublishedAt, pregameIso);
  assert.equal(candidate.sourceTimestamp, null,
    'Google RSS publication time is discovery metadata, not a verified publisher-page timestamp');
  assert.equal(candidate.verificationStatus, 'discovered_only');
  assert.equal(candidate.pregameEligible, false);
});

test('Google result pages and snippets alone cannot be promoted to factual evidence', () => {
  const api = registry();
  const record = normalize(api, evidence('google_search', 'availability', 'Player A is active', {
    sourceUrl: 'https://www.google.com/search?q=player+availability',
    contentFetched: false,
    contentSha256: null,
  }));
  assert.equal(record.trustStatus, 'discovery_only');
  assert.equal(record.pregameEligible, false);
});

test('conflicting trusted sources preserve both values and require review', () => {
  const api = registry();
  const result = api.reconcileEvidence({
    category: 'availability',
    kickoffIso,
    records: [
      normalize(api, evidence('nfl_official', 'availability', { status: 'active' })),
      normalize(api, evidence('espn', 'availability', { status: 'out' })),
    ],
  });
  assert.equal(result.status, 'conflict');
  assert.equal(result.reviewRequired, true);
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.conflicts.map(item => item.value).sort(), ['active', 'out']);
});

test('same publisher family cannot count as independent corroboration', () => {
  const api = registry();
  const result = api.reconcileEvidence({
    category: 'defense_allowance',
    kickoffIso,
    records: [
      normalize(api, evidence('espn', 'defense_allowance', { allowed: 120 }, {
        sourceGroup: 'spoofed-independent-provider-a', sourceUrl: 'https://www.espn.com/nfl/stats/team/_/view/defense',
      })),
      normalize(api, evidence('espn', 'defense_allowance', { allowed: 120 }, {
        sourceGroup: 'spoofed-independent-provider-b', sourceUrl: 'https://www.espn.com/nfl/stats/team/_/view/another-page',
      })),
    ],
  });
  assert.equal(result.independentSourceCount, 1);
  assert.equal(result.status, 'insufficient_corroboration');
});

test('a manifest cannot label a source as fallback without a reason and unavailable primary identity', () => {
  const api = registry();
  const noReason = normalize(api, evidence('espn', 'availability', { status: 'questionable' }, {
    sourceRole: 'fallback', unavailablePrimarySourceId: 'nfl_official',
  }));
  assert.equal(noReason.sourceRole, 'unapproved');
  assert.equal(noReason.pregameEligible, false);

  const noPrimaryIdentity = normalize(api, evidence('espn', 'availability', { status: 'questionable' }, {
    sourceRole: 'fallback', fallbackReason: 'primary source unavailable',
  }));
  assert.equal(noPrimaryIdentity.sourceRole, 'unapproved');
  assert.equal(noPrimaryIdentity.pregameEligible, false);

  const explicitFallback = normalize(api, evidence('espn', 'availability', { status: 'questionable' }, {
    sourceRole: 'fallback', fallbackReason: 'NFL injury feed unavailable',
    unavailablePrimarySourceId: 'nfl_official',
  }));
  assert.equal(explicitFallback.sourceRole, 'fallback');
  assert.equal(explicitFallback.pregameEligible, true);
});

test('fallback is not used while another applicable primary source remains unverified', () => {
  const api = registry();
  const result = api.reconcileEvidence({
    category: 'availability', kickoffIso, targetTeamCode: 'TB',
    unavailableSources: [{ sourceId: 'nfl_official', reason: 'league_report_unavailable' }],
    records: [normalize(api, evidence('espn', 'availability', { status: 'questionable' }))],
  });
  assert.equal(result.status, 'insufficient_evidence');
  assert.equal(result.value, null);
  assert.equal(result.fallbackUsed, false);
  assert.equal(result.reviewRequired, true);
});

test('an approved fallback is explicit and records why the primary source was unavailable', () => {
  const api = registry();
  const result = api.reconcileEvidence({
    category: 'availability',
    kickoffIso,
    targetTeamCode: 'TB',
    unavailableSources: [
      { sourceId: 'nfl_official', reason: 'primary_feed_unavailable' },
      { sourceId: 'team_official', reason: 'team_report_unavailable' },
    ],
    records: [normalize(api, evidence('espn', 'availability', { status: 'questionable' }))],
  });
  assert.equal(result.status, 'fallback_used');
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.fallbackReason, 'primary_feed_unavailable');
  assert.equal(result.selectedSource.sourceId, 'espn');
  assert.equal(result.selectedSource.sourceRole, 'fallback');
  assert.equal(result.selectedSource.fallbackReason, 'primary_feed_unavailable');
  assert.equal(result.selectedSource.unavailablePrimarySourceId, 'nfl_official');
  assert.deepEqual(result.selectedSource.unavailablePrimarySourceIds, ['nfl_official', 'team_official']);
  assert.deepEqual(result.selectedSource.fallbackReasons, [
    { sourceId: 'nfl_official', reason: 'primary_feed_unavailable' },
    { sourceId: 'team_official', reason: 'team_report_unavailable' },
  ]);
});

test('an unapproved source cannot be promoted as a fallback when the primary is unavailable', () => {
  const api = registry();
  const result = api.reconcileEvidence({
    category: 'availability',
    kickoffIso,
    unavailableSources: [{ sourceId: 'nfl_official', reason: 'primary_feed_unavailable' }],
    records: [normalize(api, evidence('nflverse', 'availability', { status: 'active' }))],
  });
  assert.equal(result.status, 'insufficient_evidence');
  assert.equal(result.value, null);
  assert.equal(result.reviewRequired, true);
});

test('no reliable source produces insufficient evidence rather than a guessed value', () => {
  const api = registry();
  const result = api.reconcileEvidence({
    category: 'player_stats',
    kickoffIso,
    records: [
      normalize(api, evidence('nflverse', 'player_stats', { receivingYards: 90 })),
      normalize(api, evidence('google_search', 'player_stats', { receivingYards: 90 }, {
        sourceUrl: 'https://www.google.com/search?q=player+stats',
        contentFetched: false, contentSha256: null,
      })),
    ],
  });
  assert.equal(result.status, 'insufficient_evidence');
  assert.equal(result.value, null);
  assert.equal(result.reviewRequired, true);
});

test('sportsbook markets require a direct operator page with explicit operator, line, price and timestamp', () => {
  const api = registry();
  const direct = normalize(api, evidence('sportsbook_direct', 'market', {
    market: 'receiving_yards', line: 52.5, price: '-110',
  }, { operator: 'DraftKings' }));
  assert.equal(direct.pregameEligible, true);
  assert.equal(direct.operator, 'DraftKings');

  const searchOnly = normalize(api, evidence('google_search', 'market', {
    market: 'receiving_yards', line: 52.5, price: '-110',
  }, {
    sourceUrl: 'https://www.google.com/search?q=DraftKings+receiving+yards+odds',
    contentFetched: false, contentSha256: null, operator: 'DraftKings',
  }));
  assert.equal(searchOnly.pregameEligible, false);
  assert.notEqual(searchOnly.verificationStatus, 'verified');

  const wrongOperator = normalize(api, evidence('sportsbook_direct', 'market', {
    market: 'receiving_yards', line: 52.5, price: '-110',
  }, {
    operator: 'DraftKings',
    sourceUrl: 'https://sportsbook.fanduel.com/sports/football/nfl',
  }));
  assert.equal(wrongOperator.pregameEligible, false,
    'operator identity must agree with the direct market source domain');

  for (const overrides of [
    { operator: null },
    { rawValue: { market: 'receiving_yards', line: null, price: '-110' } },
    { rawValue: { market: 'receiving_yards', line: 52.5, price: null } },
    { sourceTimestamp: null },
  ]) {
    const incomplete = normalize(api, evidence('sportsbook_direct', 'market', {
      market: 'receiving_yards', line: 52.5, price: '-110',
    }, overrides));
    assert.equal(incomplete.pregameEligible, false,
      'missing operator, market line, price, or source timestamp must block sportsbook evidence');
  }
});
