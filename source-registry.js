'use strict';

const crypto = require('crypto');

const TEAM_DOMAINS = Object.freeze({
  ARI: 'azcardinals.com', ATL: 'atlantafalcons.com', BAL: 'baltimoreravens.com',
  BUF: 'buffalobills.com', CAR: 'panthers.com', CHI: 'chicagobears.com',
  CIN: 'bengals.com', CLE: 'clevelandbrowns.com', DAL: 'dallascowboys.com',
  DEN: 'denverbroncos.com', DET: 'detroitlions.com', GB: 'packers.com',
  HOU: 'houstontxans.com', IND: 'colts.com', JAX: 'jaguars.com',
  KC: 'chiefs.com', LV: 'raiders.com', LAC: 'chargers.com',
  LAR: 'therams.com', MIA: 'miamidolphins.com', MIN: 'vikings.com',
  NE: 'patriots.com', NO: 'neworleansaints.com', NYG: 'giants.com',
  NYJ: 'newyorkjets.com', PHI: 'philadelphiaeagles.com', PIT: 'steelers.com',
  SF: '49ers.com', SEA: 'seahawks.com', TB: 'buccaneers.com',
  TEN: 'tennesseetitans.com', WAS: 'commanders.com',
});

const SPORTSBOOK_DOMAINS = Object.freeze({
  draftkings: 'draftkings.com',
  fanduel: 'fanduel.com',
  betmgm: 'betmgm.com',
  caesars: 'caesars.com',
  espnbet: 'espnbet.com',
});

const SOURCE_REGISTRY_VERSION = 1;
const SOURCE_POLICY_VERSION = 2;
const DISCOVERY_PROVIDERS = Object.freeze(['google_search', 'google_news_rss']);

const SOURCE_POLICIES = Object.freeze({
  player_identity: {
    primarySources: ['espn', 'nfl_official', 'team_official'],
    corroboratingSources: [],
    fallbackSources: [],
    discoveryProviders: DISCOVERY_PROVIDERS,
    minimumIndependentSources: 1,
  },
  availability: {
    primarySources: ['nfl_official', 'team_official'],
    corroboratingSources: ['espn'],
    fallbackSources: ['espn'],
    discoveryProviders: DISCOVERY_PROVIDERS,
    minimumIndependentSources: 1,
  },
  schedule: {
    primarySources: ['nfl_official'],
    corroboratingSources: ['espn'],
    fallbackSources: ['espn'],
    discoveryProviders: DISCOVERY_PROVIDERS,
    minimumIndependentSources: 1,
  },
  player_stats: {
    primarySources: ['espn', 'nfl_official'],
    corroboratingSources: [],
    fallbackSources: [],
    discoveryProviders: DISCOVERY_PROVIDERS,
    minimumIndependentSources: 1,
  },
  play_by_play: {
    primarySources: ['espn', 'nfl_official'],
    corroboratingSources: [],
    fallbackSources: [],
    discoveryProviders: DISCOVERY_PROVIDERS,
    minimumIndependentSources: 1,
  },
  defense_allowance: {
    primarySources: ['espn', 'nfl_official'],
    corroboratingSources: [],
    fallbackSources: [],
    discoveryProviders: DISCOVERY_PROVIDERS,
    minimumIndependentSources: 2,
  },
  weather: {
    primarySources: ['noaa_nws'],
    corroboratingSources: ['venue_official'],
    fallbackSources: ['venue_official'],
    discoveryProviders: DISCOVERY_PROVIDERS,
    minimumIndependentSources: 1,
  },
  market: {
    primarySources: ['sportsbook_direct'],
    corroboratingSources: [],
    fallbackSources: [],
    discoveryProviders: DISCOVERY_PROVIDERS,
    minimumIndependentSources: 1,
    directProviderRequired: true,
  },
});

for (const policy of Object.values(SOURCE_POLICIES)) {
  Object.freeze(policy.primarySources);
  Object.freeze(policy.corroboratingSources);
  Object.freeze(policy.fallbackSources);
  Object.freeze(policy.discoveryProviders);
  Object.freeze(policy);
}

const MANIFEST_CATEGORIES = Object.freeze({
  stats_player: 'player_stats',
  pbp: 'play_by_play',
  snap_counts: 'player_stats',
  schedules: 'schedule',
  weekly_rosters: 'player_identity',
  depth_charts: 'player_identity',
  injuries: 'availability',
  ftn_charting: 'defense_allowance',
  players: 'player_identity',
  espn_injuries: 'availability',
});

const NFLVERSE_HOSTS = new Set(['github.com', 'raw.githubusercontent.com']);
const HEX_SHA256 = /^[a-f0-9]{64}$/i;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;

function canonicalHost(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch (_) {
    return null;
  }
}

function isHostOrSubdomain(host, root) {
  return Boolean(host && (host === root || host.endsWith('.' + root)));
}

function inferSourceIdFromUrl(sourceUrl, operator = null) {
  let parsed;
  try { parsed = new URL(sourceUrl); } catch (_) { return 'unknown'; }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return 'unknown';
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname.toLowerCase();

  if (host === 'news.google.com' || host === 'www.google.com' ||
      host === 'google.com' || host.endsWith('.google.com')) return 'google_search';
  if (NFLVERSE_HOSTS.has(host) && /(?:^|\/)nflverse\//.test(path)) return 'nflverse';
  if (isHostOrSubdomain(host, 'espn.com')) return 'espn';
  if (isHostOrSubdomain(host, 'nfl.com')) return 'nfl_official';
  if (isHostOrSubdomain(host, 'weather.gov') || isHostOrSubdomain(host, 'noaa.gov')) return 'noaa_nws';

  if (Object.values(TEAM_DOMAINS).includes(host)) return 'team_official';

  const operatorKey = normalizeOperator(operator);
  if (operatorKey && SPORTSBOOK_DOMAINS[operatorKey] &&
      isHostOrSubdomain(host, SPORTSBOOK_DOMAINS[operatorKey])) return 'sportsbook_direct';
  if (Object.values(SPORTSBOOK_DOMAINS).some(domain => isHostOrSubdomain(host, domain))) {
    return 'sportsbook_direct';
  }
  return 'unknown';
}

function normalizeOperator(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function sourceIdForRecord(record, sourceUrl) {
  return inferSourceIdFromUrl(sourceUrl, record.operator);
}

function sourceRoleFor(category, sourceId) {
  const policy = SOURCE_POLICIES[category];
  if (!policy) return 'unapproved';
  if (policy.primarySources.includes(sourceId)) return 'primary';
  if (policy.corroboratingSources.includes(sourceId)) return 'corroboration';
  if (policy.fallbackSources.includes(sourceId)) return 'fallback';
  return 'unapproved';
}

function roleAllowed(category, sourceId, role) {
  const policy = SOURCE_POLICIES[category];
  if (!policy) return false;
  if (role === 'primary') return policy.primarySources.includes(sourceId);
  if (role === 'corroboration') return policy.corroboratingSources.includes(sourceId);
  if (role === 'fallback') return policy.fallbackSources.includes(sourceId);
  return false;
}

function isTrustedSource(category, sourceId, sourceUrl, context = {}) {
  if (!SOURCE_POLICIES[category] || !sourceId || sourceId === 'nflverse' ||
      sourceId === 'google_search' || sourceId === 'unknown') return false;
  const role = sourceRoleFor(category, sourceId);
  if (role === 'unapproved') return false;
  const host = canonicalHost(sourceUrl);
  if (!host) return false;

  if (sourceId === 'espn') return isHostOrSubdomain(host, 'espn.com');
  if (sourceId === 'nfl_official') return isHostOrSubdomain(host, 'nfl.com');
  if (sourceId === 'noaa_nws') {
    return isHostOrSubdomain(host, 'weather.gov') || isHostOrSubdomain(host, 'noaa.gov');
  }
  if (sourceId === 'team_official') {
    const targetTeamCode = String(context.targetTeamCode || '').toUpperCase();
    if (!targetTeamCode || !TEAM_DOMAINS[targetTeamCode]) return false;
    return host === TEAM_DOMAINS[targetTeamCode];
  }
  if (sourceId === 'venue_official') {
    return Object.values(TEAM_DOMAINS).includes(host);
  }
  if (sourceId === 'sportsbook_direct') {
    if (category !== 'market') return false;
    const operatorKey = normalizeOperator(context.operator);
    const expectedDomain = SPORTSBOOK_DOMAINS[operatorKey];
    return Boolean(expectedDomain && isHostOrSubdomain(host, expectedDomain));
  }
  // Unknown statistical vendors are not implicitly trusted. Add a provider only
  // after its domain, category role, and data definition have been reviewed.
  return false;
}

function getSourcePolicy(category) {
  const policy = SOURCE_POLICIES[category];
  if (!policy) throw new Error('Unknown evidence category: ' + category);
  return {
    policyVersion: SOURCE_POLICY_VERSION,
    ...policy,
    primarySources: [...policy.primarySources],
    corroboratingSources: [...policy.corroboratingSources],
    fallbackSources: [...policy.fallbackSources],
    discoveryProviders: [...policy.discoveryProviders],
  };
}

function parseIsoTimestamp(value) {
  if (typeof value !== 'string') return NaN;
  const raw = value.trim();
  if (!ISO_TIMESTAMP.test(raw)) return NaN;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function validHash(value) {
  return typeof value === 'string' && HEX_SHA256.test(value);
}

function sourceGroupFor(sourceId, sourceDomain, context = {}) {
  if (sourceId === 'sportsbook_direct') return 'sportsbook:' + normalizeOperator(context.operator);
  if (sourceId === 'team_official') {
    const team = String(context.teamCode || context.targetTeamCode || '').toUpperCase();
    return 'team_official:' + (team || sourceDomain || 'unknown');
  }
  if (['espn', 'nfl_official', 'noaa_nws', 'nflverse', 'google_search'].includes(sourceId)) return sourceId;
  return sourceId + ':' + (sourceDomain || 'unknown');
}

function extractPublisherTimestamp(html) {
  const raw = String(html || '');
  const readAttribute = (tag, name) => {
    const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*[\"']([^\"']+)[\"']", "i"));
    return match ? match[1].trim() : null;
  };
  for (const match of raw.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const key = (readAttribute(tag, 'property') || readAttribute(tag, 'name') ||
      readAttribute(tag, 'itemprop') || '').toLowerCase();
    if (!['article:published_time', 'datepublished', 'date_published', 'pubdate', 'publishdate'].includes(key)) continue;
    const parsed = parseIsoTimestamp(readAttribute(tag, 'content'));
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  for (const match of raw.matchAll(/<time\b[^>]*>/gi)) {
    const tag = match[0];
    const itemprop = (readAttribute(tag, 'itemprop') || '').toLowerCase();
    const className = (readAttribute(tag, 'class') || '').toLowerCase();
    const semanticPublished = itemprop === 'datepublished' ||
      className.split(/\s+/).some(token =>
        ['published', 'published-at', 'publish-date', 'article-date', 'post-date', 'date-published'].includes(token));
    if (!semanticPublished) continue;
    const parsed = parseIsoTimestamp(readAttribute(tag, 'datetime'));
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  const jsonLd = raw.match(/"datePublished"\s*:\s*"([^"]+)"/i);
  if (jsonLd) {
    const parsed = parseIsoTimestamp(jsonLd[1]);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

function categoryForManifestName(name) {
  return MANIFEST_CATEGORIES[name] || null;
}

function stableStringify(value) {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function normalizeEvidenceRecord(record, context = {}) {
  const input = record && typeof record === 'object' ? record : {};
  const sourceUrl = input.sourceUrl || input.url || null;
  const sourceDomain = canonicalHost(sourceUrl);
  const sourceId = sourceIdForRecord(input, sourceUrl);
  const category = String(input.category || '');
  const policy = SOURCE_POLICIES[category];
  const inferredRole = sourceRoleFor(category, sourceId);
  const sourceRole = input.sourceRole || inferredRole;
  const fallbackReason = String(input.fallbackReason || '').trim();
  const unavailablePrimarySourceId = String(input.unavailablePrimarySourceId || '').trim();
  const unavailablePrimarySourceIds = Array.isArray(input.unavailablePrimarySourceIds)
    ? input.unavailablePrimarySourceIds.map(value => String(value || '').trim()).filter(Boolean)
    : (unavailablePrimarySourceId ? [unavailablePrimarySourceId] : []);
  const targetTeamCode = context.targetTeamCode || input.teamCode || input.team || null;
  const applicablePrimarySources = (policy?.primarySources || []).filter(sourceId =>
    sourceId !== 'team_official' || Boolean(targetTeamCode));
  const fallbackContextValid = sourceRole !== 'fallback' ||
    (Boolean(fallbackReason) && applicablePrimarySources.length > 0 &&
      applicablePrimarySources.every(sourceId => unavailablePrimarySourceIds.includes(sourceId)));
  const sourceRoleValid = roleAllowed(category, sourceId, sourceRole) && fallbackContextValid;
  const sourceTimestamp = input.sourceTimestamp != null && input.sourceTimestamp !== ''
    ? input.sourceTimestamp
    : (sourceId === 'espn' ? (input.feedTimestamp || null) : null);
  const retrievedAt = input.retrievedAt != null && input.retrievedAt !== ''
    ? input.retrievedAt
    : (input.fetchedAt || null);
  const kickoffIso = context.kickoffIso || null;
  const sourceMs = parseIsoTimestamp(sourceTimestamp);
  const retrievalMs = parseIsoTimestamp(retrievedAt);
  const kickoffMs = parseIsoTimestamp(kickoffIso);
  const sourceTimingStatus = !Number.isFinite(sourceMs) ? 'unverified'
    : !Number.isFinite(kickoffMs) ? 'unverified_kickoff'
      : sourceMs >= kickoffMs ? 'retrospective' : 'pre_kickoff';
  const availableAtCutoff = Number.isFinite(retrievalMs) &&
    Number.isFinite(kickoffMs) && retrievalMs < kickoffMs;
  const sourcePrecedesRetrieval = Number.isFinite(sourceMs) &&
    Number.isFinite(retrievalMs) && sourceMs <= retrievalMs;
  const discoveryProvider = String(input.discoveryProvider || '').trim() || null;
  const discoveryQuery = String(input.discoveryQuery || '').trim() || null;
  const discoveredAt = input.discoveredAt || null;
  const discoveryPublishedAt = input.discoveryPublishedAt || null;
  const discoveryMs = parseIsoTimestamp(discoveredAt);
  const discoveryPublishedMs = parseIsoTimestamp(discoveryPublishedAt);
  const hasDiscoveryMetadata = Boolean(discoveryProvider || discoveryQuery || discoveredAt || discoveryPublishedAt);
  const discoveryProviderAllowed = !hasDiscoveryMetadata ||
    Boolean(policy?.discoveryProviders?.includes(discoveryProvider));
  let discoveryTimingStatus = 'not_applicable';
  if (hasDiscoveryMetadata) {
    if (!discoveryProviderAllowed) {
      discoveryTimingStatus = 'unapproved_discovery_provider';
    } else if (!discoveryProvider || !discoveryQuery || !Number.isFinite(discoveryMs) ||
        !Number.isFinite(retrievalMs) || !Number.isFinite(kickoffMs)) {
      discoveryTimingStatus = 'unverified_discovery';
    } else if (discoveryMs > retrievalMs) {
      discoveryTimingStatus = 'discovery_after_retrieval';
    } else if (discoveryMs >= kickoffMs) {
      discoveryTimingStatus = 'post_kickoff_discovery';
    } else if (discoveryPublishedAt &&
        (!Number.isFinite(discoveryPublishedMs) || discoveryPublishedMs > discoveryMs)) {
      discoveryTimingStatus = 'invalid_discovery_publication_time';
    } else {
      discoveryTimingStatus = 'pregame_discovered';
    }
  }
  const operator = input.operator || null;
  const sourceTrusted = sourceRoleValid && isTrustedSource(category, sourceId, sourceUrl, {
    ...context, operator,
    targetTeamCode: context.targetTeamCode || input.teamCode || input.team || null,
  });
  const trustStatus = sourceId === 'nflverse' ? 'excluded'
    : sourceId === 'google_search' ? 'discovery_only'
      : sourceTrusted ? 'trusted' : 'untrusted';
  const contentFetched = input.contentFetched === true;
  let verificationStatus = trustStatus === 'discovery_only' ? 'discovered_only'
    : input.verificationStatus || (contentFetched && validHash(input.contentSha256) ? 'verified' : 'unverified');
  if (verificationStatus === 'verified' && (!contentFetched || !validHash(input.contentSha256))) {
    verificationStatus = 'unverified';
  }

  let scopeStatus = 'not_applicable';
  if (sourceId === 'team_official') {
    const target = String(context.targetTeamCode || input.teamCode || input.team || '').toUpperCase();
    const recordTeam = String(input.teamCode || input.team || '').toUpperCase();
    scopeStatus = TEAM_DOMAINS[target] && sourceDomain === TEAM_DOMAINS[target] && recordTeam === target
      ? 'matched' : 'mismatch';
  }

  let marketEvidenceValid = true;
  if (category === 'market') {
    const raw = input.rawValue && typeof input.rawValue === 'object' ? input.rawValue : {};
    const hasLine = raw.line !== null && raw.line !== undefined &&
      String(raw.line).trim() !== '';
    const line = hasLine ? Number(raw.line) : NaN;
    const price = String(raw.price ?? '').trim();
    marketEvidenceValid = sourceId === 'sportsbook_direct' && Boolean(operator) &&
      Boolean(String(raw.market || '').trim()) && Number.isFinite(line) &&
      /^[+-]?\d+(?:\.\d+)?$/.test(price);
  }

  const contentSha256 = input.contentSha256 || null;
  const pregameEligible = Boolean(
    sourceTrusted &&
    sourceTimingStatus === 'pre_kickoff' &&
    availableAtCutoff &&
    sourcePrecedesRetrieval &&
    ['not_applicable', 'pregame_discovered'].includes(discoveryTimingStatus) &&
    contentFetched &&
    validHash(contentSha256) &&
    verificationStatus === 'verified' &&
    scopeStatus !== 'mismatch' &&
    marketEvidenceValid
  );

  return {
    ...input,
    registryVersion: SOURCE_REGISTRY_VERSION,
    policyVersion: SOURCE_POLICY_VERSION,
    reportedSourceId: Object.prototype.hasOwnProperty.call(input, 'reportedSourceId') ? input.reportedSourceId : (input.sourceId || null),
    reportedSourceRole: Object.prototype.hasOwnProperty.call(input, 'reportedSourceRole') ? input.reportedSourceRole : (input.sourceRole || null),
    sourceId,
    category,
    sourceRole: sourceRoleValid ? sourceRole : 'unapproved',
    sourceUrl,
    sourceDomain,
    sourceGroup: sourceGroupFor(sourceId, sourceDomain, {
      ...context, operator, teamCode: input.teamCode || input.team,
    }),
    sourceTimestamp: sourceTimestamp || null,
    retrievedAt: retrievedAt || null,
    sourceTimingStatus,
    availableAtCutoff,
    sourcePrecedesRetrieval,
    discoveryProvider,
    discoveryQuery,
    discoveredAt,
    discoveryPublishedAt,
    discoveryTimingStatus,
    trustStatus,
    verificationStatus,
    contentFetched,
    scopeStatus,
    pregameEligible,
    operator,
  };
}

function normalizeSourceManifest(manifest, options = {}) {
  const input = manifest && typeof manifest === 'object' ? manifest : {};
  const sources = Object.fromEntries(Object.entries(input.sources || {}).map(([name, sourceValue]) => {
    const source = sourceValue && typeof sourceValue === 'object' ? sourceValue : {};
    const sourceUrl = source.sourceUrl || source.url || null;
    const sourceId = sourceIdForRecord(source, sourceUrl);
    const category = source.category || categoryForManifestName(name) || '';
    const sourceTimestamp = source.sourceTimestamp != null && source.sourceTimestamp !== ''
      ? source.sourceTimestamp
      : (sourceId === 'espn' ? (source.feedTimestamp || null) : null);
    const retrievedAt = source.retrievedAt != null && source.retrievedAt !== ''
      ? source.retrievedAt : (source.fetchedAt || null);
    const normalizedRecord = normalizeEvidenceRecord({
      ...source,
      reportedSourceId: Object.prototype.hasOwnProperty.call(source, 'reportedSourceId') ? source.reportedSourceId : (source.sourceId || null),
      reportedSourceRole: Object.prototype.hasOwnProperty.call(source, 'reportedSourceRole') ? source.reportedSourceRole : (source.sourceRole || null),
      sourceId,
      category,
      sourceUrl,
      sourceTimestamp,
      retrievedAt,
    }, options);
    const sourceDomain = normalizedRecord.sourceDomain;
    return [name, {
      ...source,
      reportedSourceId: Object.prototype.hasOwnProperty.call(source, 'reportedSourceId') ? source.reportedSourceId : (source.sourceId || null),
      reportedSourceRole: Object.prototype.hasOwnProperty.call(source, 'reportedSourceRole') ? source.reportedSourceRole : (source.sourceRole || null),
      reportedDomain: source.reportedDomain ?? (source.domain && source.domain !== sourceDomain ? source.domain : null),
      sourceId,
      category,
      sourceRole: normalizedRecord.sourceRole,
      registryVersion: normalizedRecord.registryVersion,
      policyVersion: normalizedRecord.policyVersion,
      sourceUrl,
      sourceDomain,
      domain: sourceDomain,
      sourceTimestamp: normalizedRecord.sourceTimestamp,
      feedTimestamp: source.feedTimestamp ?? null,
      retrievedAt: normalizedRecord.retrievedAt,
      fetchedAt: source.fetchedAt ?? null,
      sourceTimingStatus: normalizedRecord.sourceTimingStatus,
      availableAtCutoff: normalizedRecord.availableAtCutoff,
      sourcePrecedesRetrieval: normalizedRecord.sourcePrecedesRetrieval,
      discoveryProvider: source.discoveryProvider || null,
      discoveryQuery: source.discoveryQuery || null,
      discoveredAt: source.discoveredAt || null,
      discoveryPublishedAt: normalizedRecord.discoveryPublishedAt,
      discoveryTimingStatus: normalizedRecord.discoveryTimingStatus,
      verificationStatus: normalizedRecord.verificationStatus,
      contentFetched: normalizedRecord.contentFetched,
      contentSha256: source.contentSha256 || null,
      sourceGroup: normalizedRecord.sourceGroup,
      corroboration: Array.isArray(source.corroboration) ? source.corroboration : [],
      conflicts: Array.isArray(source.conflicts) ? source.conflicts : [],
      trustStatus: normalizedRecord.trustStatus,
      pregameEligible: normalizedRecord.pregameEligible,
    }];
  }));

  return {
    registryVersion: SOURCE_REGISTRY_VERSION,
    season: input.season ?? null,
    startedAt: input.startedAt ?? null,
    finishedAt: input.finishedAt ?? null,
    ok: input.ok === true,
    failures: Array.isArray(input.failures) ? input.failures : [],
    sources,
  };
}

function normalizeSearchDiscovery({ provider, query, discoveredAt, category, results = [] } = {}) {
  const discoveryProvider = String(provider || '');
  const candidates = (Array.isArray(results) ? results : []).map(result => {
    const sourceUrl = result.url || result.link || null;
    const sourceDomain = canonicalHost(sourceUrl);
    const inferredSourceId = inferSourceIdFromUrl(sourceUrl);
    return {
      title: result.title || null,
      snippet: result.snippet || null,
      sourceId: inferredSourceId,
      category: category || '',
      sourceUrl,
      sourceDomain,
      discoveryProvider,
      discoveryQuery: query || null,
      discoveredAt: discoveredAt || null,
      discoveryPublishedAt: result.publishedAt || null,
      sourceTimestamp: null,
      retrievedAt: null,
      verificationStatus: 'discovered_only',
      trustStatus: 'discovery_only',
      pregameEligible: false,
    };
  });
  return { registryVersion: SOURCE_REGISTRY_VERSION, provider: discoveryProvider, query: query || null, discoveredAt: discoveredAt || null, candidates };
}

function reconcileEvidence({
  category, kickoffIso, targetTeamCode = null, records = [], unavailableSources = [],
} = {}) {
  const normalized = (Array.isArray(records) ? records : []).map(record =>
    normalizeEvidenceRecord(record, { kickoffIso, targetTeamCode }));
  const trusted = normalized.filter(record => record.pregameEligible && record.trustStatus === 'trusted');
  if (!trusted.length) {
    return {
      status: 'insufficient_evidence', value: null, selectedSource: null,
      records: normalized, conflicts: [], independentSourceCount: 0, reviewRequired: true,
      fallbackUsed: false, fallbackReason: null,
    };
  }

  const distinctValues = new Map();
  for (const record of trusted) {
    const key = stableStringify(record.rawValue);
    if (!distinctValues.has(key)) distinctValues.set(key, []);
    distinctValues.get(key).push(record);
  }
  if (distinctValues.size > 1) {
    const conflicts = trusted.map(record => ({
      sourceId: record.sourceId, sourceUrl: record.sourceUrl,
      sourceGroup: record.sourceGroup || record.sourceId,
      value: record.rawValue && typeof record.rawValue === 'object' &&
        Object.prototype.hasOwnProperty.call(record.rawValue, 'status')
        ? record.rawValue.status : record.rawValue,
      rawValue: record.rawValue,
    }));
    return {
      status: 'conflict', value: null, selectedSource: null,
      records: normalized, conflicts, independentSourceCount: new Set(trusted.map(r => r.sourceGroup || r.sourceId)).size,
      reviewRequired: true, fallbackUsed: false, fallbackReason: null,
    };
  }

  const policy = SOURCE_POLICIES[category];
  const primary = trusted.filter(record => policy?.primarySources.includes(record.sourceId));
  const independentSourceCount = new Set(trusted.map(record => record.sourceGroup || record.sourceId)).size;
  const minimum = policy?.minimumIndependentSources || 1;
  if (independentSourceCount < minimum) {
    return {
      status: 'insufficient_corroboration', value: null, selectedSource: null,
      records: normalized, conflicts: [], independentSourceCount,
      reviewRequired: true, fallbackUsed: false, fallbackReason: null,
    };
  }

  if (primary.length) {
    const selectedSource = primary[0];
    return {
      status: 'verified', value: selectedSource.rawValue, selectedSource,
      records: normalized, conflicts: [], independentSourceCount,
      reviewRequired: false, fallbackUsed: false, fallbackReason: null,
    };
  }

  const unavailable = new Map((Array.isArray(unavailableSources) ? unavailableSources : [])
    .map(item => [item.sourceId, item.reason || 'primary_unavailable']));
  const applicablePrimarySources = policy.primarySources.filter(sourceId =>
    sourceId !== 'team_official' || Boolean(targetTeamCode));
  const unavailablePrimarySources = applicablePrimarySources
    .filter(sourceId => unavailable.has(sourceId))
    .map(sourceId => ({ sourceId, reason: unavailable.get(sourceId) }));
  const allPrimaryUnavailable = applicablePrimarySources.length > 0 &&
    unavailablePrimarySources.length === applicablePrimarySources.length;
  const fallback = trusted.find(record => policy?.fallbackSources.includes(record.sourceId));
  if (fallback && allPrimaryUnavailable) {
    const fallbackReason = unavailablePrimarySources[0]?.reason || null;
    const unavailablePrimarySourceIds = unavailablePrimarySources.map(item => item.sourceId);
    const selectedSource = {
      ...fallback, sourceRole: 'fallback', fallbackReason,
      unavailablePrimarySourceId: unavailablePrimarySourceIds[0] || null,
      unavailablePrimarySourceIds, fallbackReasons: unavailablePrimarySources,
    };
    return {
      status: 'fallback_used', value: fallback.rawValue, selectedSource,
      records: normalized, conflicts: [], independentSourceCount,
      reviewRequired: false, fallbackUsed: true, fallbackReason,
      fallbackReasons: unavailablePrimarySources,
    };
  }

  return {
    status: 'insufficient_evidence', value: null, selectedSource: null,
    records: normalized, conflicts: [], independentSourceCount,
    reviewRequired: true, fallbackUsed: false, fallbackReason: null,
  };
}

module.exports = {
  SOURCE_REGISTRY_VERSION,
  SOURCE_POLICY_VERSION,
  SOURCE_POLICIES,
  TEAM_DOMAINS,
  SPORTSBOOK_DOMAINS,
  getSourcePolicy,
  isTrustedSource,
  inferSourceIdFromUrl,
  normalizeEvidenceRecord,
  normalizeSourceManifest,
  normalizeSearchDiscovery,
  reconcileEvidence,
  parseIsoTimestamp,
  extractPublisherTimestamp,
  validHash,
};
