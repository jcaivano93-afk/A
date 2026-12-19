'use strict';

const crypto = require('crypto');
const G = require('./gaps');
const News = require('./player-news-search');
const Adjudication = require('./player-adjudication');
const SourceRegistry = require('./source-registry');

const TEAM_BY_HEADING = Object.fromEntries(Object.entries(Adjudication.TEAM_NAMES)
  .flatMap(([team, names]) => names.map(name => [normalizeName(name), team])));
const TEAM_ALIASES = { LA: 'LAR', STL: 'LAR', WSH: 'WAS', JAC: 'JAX', OAK: 'LV', SD: 'LAC', ARZ: 'ARI' };
function canonicalTeam(value) { const team = String(value || '').toUpperCase(); return TEAM_ALIASES[team] || team; }

const POLL_SLOT_MS = 15 * 60 * 1000;
const SEARCH_LEAD_MS = 90 * 60 * 1000;
const MIN_INACTIVES_PER_TEAM = 5;

function normalizeName(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\b(jr|sr|ii|iii|iv)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function stripHtml(value) {
  return Adjudication.cleanText(String(value || '').replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' '));
}

function teamFromHeading(value) {
  return TEAM_BY_HEADING[normalizeName(value)] || null;
}

function officialInactiveIntegrityPayload(report) {
  const teams = [canonicalTeam(report.homeTeam), canonicalTeam(report.awayTeam)];
  const inactiveByTeam = {};
  const inactiveCounts = {};
  for (const team of teams) {
    inactiveByTeam[team] = report.inactiveByTeam?.[team];
    inactiveCounts[team] = report.inactiveCounts?.[team];
  }
  return JSON.stringify({
    source: report.source, sourceId: report.sourceId || null,
    category: report.category || null, sourceRole: report.sourceRole || null,
    url: report.url, title: report.title,
    sourceSha256: report.sourceSha256,
    contentSha256: report.contentSha256 || null,
    sourceTimestamp: report.sourceTimestamp || null,
    retrievedAt: report.retrievedAt || null,
    discoveryProvider: report.discoveryProvider || null,
    discoveryQuery: report.discoveryQuery || null,
    discoveredAt: report.discoveredAt || null,
    discoveryPublishedAt: report.discoveryPublishedAt || null,
    week: Number(report.week), homeTeam: teams[0], awayTeam: teams[1],
    publishedAt: report.publishedAt, fetchedAt: report.fetchedAt,
    inactiveByTeam, inactiveCounts,
  });
}

function computeOfficialInactiveReportSha256(report) {
  return crypto.createHash('sha256').update(officialInactiveIntegrityPayload(report)).digest('hex');
}

function parseListItem(value) {
  let item = stripHtml(value).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  item = item.replace(/\s*\([^)]*\)\s*$/, '').trim();
  item = item.replace(/^(?:QB|RB|WR|TE|OL|DL|DE|DT|LB|CB|S|P|K|G|T|C|OT|OG|FB|LS|DB|EDGE|OLB|ILB|NT)\s+/i, '');
  return item;
}

function extractPublisherPublishedAt(html) {
  const raw = String(html || '');
  const readAttribute = (tag, name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = tag.match(new RegExp("\\b" + escaped + "\\s*=\\s*[\"']([^\"']+)[\"']", "i"));
    return match ? match[1].trim() : null;
  };
  for (const match of raw.matchAll(/<meta\\b[^>]*>/gi)) {
    const tag = match[0];
    const key = (readAttribute(tag, 'property') || readAttribute(tag, 'name') ||
      readAttribute(tag, 'itemprop') || '').toLowerCase();
    if (!['article:published_time', 'datepublished', 'date_published', 'pubdate', 'publishdate'].includes(key)) continue;
    const value = readAttribute(tag, 'content');
    const parsed = SourceRegistry.parseIsoTimestamp(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  for (const match of raw.matchAll(/<time\\b[^>]*>/gi)) {
    const value = readAttribute(match[0], 'datetime');
    const parsed = SourceRegistry.parseIsoTimestamp(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  const jsonLd = raw.match(/"datePublished"\\s*:\\s*"([^"]+)"/i);
  if (jsonLd) {
    const parsed = SourceRegistry.parseIsoTimestamp(jsonLd[1]);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

function parseOfficialInactiveReport({
  html, finalUrl, week, homeTeam, awayTeam, kickoffIso, fetchedAt,
  discoveryPublishedAt, discoveryProvider = 'google_news_rss', discoveryQuery = null, discoveredAt = null,
}) {
  const host = (() => { try { return new URL(finalUrl).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } })();
  if (host !== 'nfl.com' && !host.endsWith('.nfl.com')) return { ok: false, reason: 'not_official_nfl_host' };
  const source = String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const titleMatch = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripHtml(titleMatch?.[1] || '');
  const plain = stripHtml(source);
  if (!/inactive/i.test(title + ' ' + finalUrl)) return { ok: false, reason: 'not_an_inactives_article' };
  if (!new RegExp('\\bweek\\s+' + Number(week) + '\\b', 'i').test(title + ' ' + plain.slice(0, 12000))) {
    return { ok: false, reason: 'wrong_or_unverified_week' };
  }
  const kickoff = SourceRegistry.parseIsoTimestamp(kickoffIso);
  const fetched = SourceRegistry.parseIsoTimestamp(fetchedAt);
  const publisherPublishedAt = extractPublisherPublishedAt(html);
  const published = SourceRegistry.parseIsoTimestamp(publisherPublishedAt);
  if (!Number.isFinite(kickoff) || !Number.isFinite(fetched) || fetched >= kickoff) {
    return { ok: false, reason: 'not_fetched_before_kickoff' };
  }
  if (!Number.isFinite(published)) {
    return { ok: false, reason: 'missing_or_invalid_publisher_timestamp' };
  }
  if (published > fetched) {
    return { ok: false, reason: 'publisher_timestamp_after_retrieval' };
  }
  if (new Date(published).getUTCFullYear() !== 2026 || published >= kickoff) {
    return { ok: false, reason: 'not_a_2026_published_before_kickoff_report' };
  }

  const headings = [];
  const headingRegex = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  for (const match of source.matchAll(headingRegex)) {
    const team = teamFromHeading(match[2]);
    if (team) headings.push({ team, index: match.index, end: match.index + match[0].length });
  }
  let pairIndex = -1;
  for (let i = 0; i < headings.length - 1; i++) {
    const pair = new Set([headings[i].team, headings[i + 1].team]);
    if (pair.size === 2 && pair.has(canonicalTeam(homeTeam)) && pair.has(canonicalTeam(awayTeam))) {
      pairIndex = i; break;
    }
  }
  if (pairIndex < 0) return { ok: false, reason: 'target_teams_not_adjacent_in_official_report' };

  const inactiveByTeam = {};
  const inactiveDisplayNamesByTeam = {};
  for (const heading of headings.slice(pairIndex, pairIndex + 2)) {
    const next = source.slice(heading.end);
    const nextHeading = next.search(/<h[1-6]\b/i);
    const section = nextHeading >= 0 ? next.slice(0, nextHeading) : next;
    const names = [...section.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
      .map(match => parseListItem(match[1])).filter(Boolean);
    const uniqueDisplayNames = [...new Set(names)];
    const unique = [...new Set(uniqueDisplayNames.map(normalizeName).filter(Boolean))];
    if (unique.length < MIN_INACTIVES_PER_TEAM) {
      return { ok: false, reason: 'incomplete_inactive_list', team: heading.team, listedCount: unique.length };
    }
    inactiveByTeam[heading.team] = unique;
    inactiveDisplayNamesByTeam[heading.team] = uniqueDisplayNames;
  }
  const sourceSha256 = crypto.createHash('sha256').update(String(html || '')).digest('hex');
  const discoveryPublished = SourceRegistry.parseIsoTimestamp(discoveryPublishedAt);
  const report = {
    ok: true, complete: true, source: 'NFL.com official game-day inactive report',
    sourceId: 'nfl_official', category: 'availability', sourceRole: 'primary',
    title, url: finalUrl, sourceUrl: finalUrl,
    sourceTimestamp: new Date(published).toISOString(),
    publishedAt: new Date(published).toISOString(),
    fetchedAt: new Date(fetched).toISOString(), retrievedAt: new Date(fetched).toISOString(),
    discoveryProvider, discoveryQuery, discoveredAt,
    discoveryPublishedAt: Number.isFinite(discoveryPublished) ? new Date(discoveryPublished).toISOString() : null,
    sourceSha256, contentSha256: sourceSha256, contentFetched: true,
    week: Number(week), homeTeam: String(homeTeam).toUpperCase(), awayTeam: String(awayTeam).toUpperCase(),
    inactiveByTeam, inactiveDisplayNamesByTeam,
    inactiveCounts: Object.fromEntries(Object.entries(inactiveByTeam).map(([team, names]) => [team, names.length])),
  };
  report.reportSha256 = computeOfficialInactiveReportSha256(report);
  return report;
}

function reconcileOfficialInactiveReport({ report, game, player, rosterRows = [], primaryAvailability = null } = {}) {
  const provenance = {
    source: report?.source || null,
    sourceUrl: report?.url || null,
    sourceTitle: report?.title || null,
    sourceTimestamp: report?.sourceTimestamp || null,
    sourcePublishedAt: report?.publishedAt || null,
    sourceFetchedAt: report?.fetchedAt || null,
    discoveryProvider: report?.discoveryProvider || null,
    discoveryQuery: report?.discoveryQuery || null,
    discoveredAt: report?.discoveredAt || null,
    discoveryPublishedAt: report?.discoveryPublishedAt || null,
    sourceSha256: report?.sourceSha256 || null,
  };
  const unknown = (evidenceStatus, extra = {}) => ({
    status: 'unknown', evidenceStatus, reviewRequired: evidenceStatus !== 'incomplete_report',
    conflicts: [], ...provenance, ...extra,
  });
  if (!report?.ok || report.complete !== true ||
      !report.inactiveByTeam || typeof report.inactiveByTeam !== 'object') {
    return unknown('incomplete_report', { reviewRequired: true });
  }

  if (report.sourceId !== 'nfl_official' || report.category !== 'availability' ||
      report.sourceRole !== 'primary') {
    return unknown('unverified_source_provenance', { reviewRequired: true });
  }
  if (!/^[a-f0-9]{64}$/i.test(String(report.sourceSha256 || '')) ||
      !/^[a-f0-9]{64}$/i.test(String(report.reportSha256 || '')) ||
      report.contentSha256 !== report.sourceSha256) {
    return unknown('invalid_source_integrity', { reviewRequired: true });
  }
  if (computeOfficialInactiveReportSha256(report) !== String(report.reportSha256).toLowerCase()) {
    return unknown('invalid_source_integrity', { reviewRequired: true });
  }
  if (!report.sourceTimestamp || report.sourceTimestamp !== report.publishedAt ||
      !Number.isFinite(SourceRegistry.parseIsoTimestamp(report.sourceTimestamp)) ||
      !Number.isFinite(SourceRegistry.parseIsoTimestamp(report.fetchedAt)) ||
      !Number.isFinite(SourceRegistry.parseIsoTimestamp(report.retrievedAt || report.fetchedAt)) ||
      SourceRegistry.parseIsoTimestamp(report.sourceTimestamp) >
        SourceRegistry.parseIsoTimestamp(report.retrievedAt || report.fetchedAt)) {
    return unknown('invalid_source_timestamp', { reviewRequired: true });
  }

  const kickoffIso = game?.kickoffIso || game?.kickoff_iso || null;
  const normalizedEvidence = SourceRegistry.normalizeEvidenceRecord({
    ...report,
    sourceUrl: report.url,
    sourceTimestamp: report.sourceTimestamp,
    retrievedAt: report.retrievedAt || report.fetchedAt,
    contentFetched: true,
    contentSha256: report.sourceSha256,
    rawValue: {
      inactiveByTeam: report.inactiveByTeam,
      inactiveCounts: report.inactiveCounts,
    },
  }, { kickoffIso });
  if (normalizedEvidence.trustStatus !== 'trusted') {
    return unknown('unverified_official_source', {
      reviewRequired: true,
      trustStatus: normalizedEvidence.trustStatus,
    });
  }
  if (normalizedEvidence.sourceTimingStatus !== 'pre_kickoff' ||
      !normalizedEvidence.availableAtCutoff) {
    return unknown('not_pregame_evidence', {
      reviewRequired: true,
      sourceTimingStatus: normalizedEvidence.sourceTimingStatus,
    });
  }
  if (!normalizedEvidence.sourcePrecedesRetrieval) {
    return unknown('invalid_source_timestamp', { reviewRequired: true });
  }
  const kickoff = SourceRegistry.parseIsoTimestamp(kickoffIso);
  const published = SourceRegistry.parseIsoTimestamp(report.sourceTimestamp);
  const fetched = SourceRegistry.parseIsoTimestamp(report.fetchedAt);
  if (!Number.isFinite(kickoff) || !Number.isFinite(published) || !Number.isFinite(fetched)) {
    return unknown('invalid_source_timestamp', { reviewRequired: true });
  }
  if (new Date(published).getUTCFullYear() !== 2026 ||
      new Date(fetched).getUTCFullYear() !== 2026) {
    return unknown('invalid_source_timestamp', { reviewRequired: true });
  }
  // The live ingestion searches within the 90-minute pre-kickoff window.
  // Older cached/fetched reports cannot establish the game's final availability.
  if (kickoff - fetched > SEARCH_LEAD_MS) {
    return unknown('not_pregame_evidence', { reviewRequired: true });
  }

  const week = Number(game?.week);
  const homeTeam = canonicalTeam(game?.homeTeam || game?.home_team);
  const awayTeam = canonicalTeam(game?.awayTeam || game?.away_team);
  if (!Number.isInteger(week) || Number(report.week) !== week ||
      canonicalTeam(report.homeTeam) !== homeTeam || canonicalTeam(report.awayTeam) !== awayTeam ||
      !homeTeam || !awayTeam || homeTeam === awayTeam) {
    return unknown('scope_mismatch', { reviewRequired: true });
  }
  for (const requiredTeam of [homeTeam, awayTeam]) {
    const names = report.inactiveByTeam[requiredTeam];
    const count = report.inactiveCounts?.[requiredTeam];
    if (!Array.isArray(names) || names.length < MIN_INACTIVES_PER_TEAM ||
        names.some(value => typeof value !== 'string' || !normalizeName(value)) ||
        new Set(names.map(normalizeName)).size !== names.length ||
        !Number.isInteger(count) || count !== names.length) {
      return unknown('incomplete_report', { reviewRequired: true });
    }
  }

  const team = canonicalTeam(player?.team);
  if (team !== homeTeam && team !== awayTeam) {
    return unknown('scope_mismatch', { reviewRequired: true });
  }
  const name = normalizeName(player?.name || player?.full_name);
  if (!name) return unknown('missing_player_identity', { reviewRequired: true });

  const candidates = (rosterRows || []).filter(row =>
    Number(row.season) === 2026 && Number(row.week) === week &&
    canonicalTeam(row.team) === team && normalizeName(row.full_name || row.name) === name);
  const listedInactiveForTeam = Array.isArray(report.inactiveByTeam[team]) &&
    report.inactiveByTeam[team].some(value => normalizeName(value) === name);
  // NFL.com lists names, not GSIS IDs. A supplied player ID cannot disambiguate
  // a name-only inactive entry when that name belongs to multiple roster players.
  if (listedInactiveForTeam && candidates.length > 1) {
    return unknown('ambiguous_player_match', { reviewRequired: true });
  }
  let identityRows = candidates;
  if (player?.gsis_id) {
    identityRows = candidates.filter(row => String(row.gsis_id || '') === String(player.gsis_id));
  }
  if (identityRows.length > 1 || (!player?.gsis_id && candidates.length > 1)) {
    return unknown('ambiguous_player_match', { reviewRequired: true });
  }
  const roster = identityRows[0];
  if (!roster) {
    return unknown('missing_roster_identity', { reviewRequired: true });
  }
  if (player?.gsis_id && String(roster.gsis_id || '') !== String(player.gsis_id)) {
    return unknown('roster_identity_mismatch', { reviewRequired: true });
  }

  const inactiveNames = report.inactiveByTeam[team].map(normalizeName);
  const listedInactive = inactiveNames.includes(name);
  const primaryStatus = String(primaryAvailability?.status || '').toLowerCase();
  const conflicts = [];
  if (listedInactive) {
    if (primaryStatus === 'active' || primaryStatus === 'available') {
      conflicts.push({ source: primaryAvailability.source || 'primary_availability', status: primaryStatus,
        officialStatus: 'inactive' });
    }
    return {
      status: 'out', evidenceStatus: 'verified_official_inactive',
      reviewRequired: conflicts.length > 0, conflicts,
      matchedBy: player?.gsis_id ? 'gsis_roster_name' : 'unique_roster_name',
      rosterStatus: String(roster.status || '').toUpperCase() || null,
      ...provenance,
    };
  }

  if (primaryStatus === 'doubtful') {
    return { status: 'out', evidenceStatus: 'primary_doubtful', reviewRequired: false,
      conflicts, matchedBy: player?.gsis_id ? 'gsis_roster_name' : 'unique_roster_name',
      rosterStatus: String(roster.status || '').toUpperCase() || null, ...provenance };
  }
  if (primaryStatus === 'out') {
    conflicts.push({ source: primaryAvailability.source || 'primary_availability', status: 'out',
      officialStatus: 'not_listed_on_inactive_report' });
    return unknown('source_conflict', { reviewRequired: true, conflicts });
  }

  const rosterStatus = String(roster.status || '').toUpperCase();
  if (rosterStatus !== 'ACT') {
    return unknown('roster_status_conflict', { reviewRequired: true, rosterStatus });
  }
  if (primaryStatus === 'inactive' || primaryStatus === 'injured_reserve' ||
      primaryStatus === 'suspended') {
    conflicts.push({ source: primaryAvailability.source || 'primary_availability',
      status: primaryStatus, officialStatus: 'not_listed_on_inactive_report' });
    return unknown('source_conflict', { reviewRequired: true, conflicts });
  }
  return {
    status: 'active', evidenceStatus: 'verified_official_not_listed',
    // Official roster presence does not resolve missing or questionable medical
    // evidence. Keep those states held for individual verification.
    reviewRequired: ['unknown', 'questionable'].includes(primaryStatus), conflicts,
    matchedBy: player?.gsis_id ? 'gsis_roster_name' : 'unique_roster_name',
    rosterStatus, ...provenance,
  };
}

function applyOfficialInactiveReport({ audits = [], rosterRows = [], report, game, kickoffIso }) {
  let confirmedActive = 0, confirmedInactive = 0, unresolved = 0;
  for (const audit of audits) {
    const result = reconcileOfficialInactiveReport({
      report, game: { ...game, week: game?.week, kickoffIso: kickoffIso || game?.kickoff_iso || game?.kickoffIso },
      player: { gsis_id: audit.gsis_id, name: audit.name, team: audit.team },
      rosterRows, primaryAvailability: audit.injury,
    });
    audit.gameDayAvailability = result;
    const existingReviewFlag = (audit.flags || []).some(flag => flag.severity === 'review');
    const preserveReviewHold = Boolean(audit.reviewRequired || existingReviewFlag || result.reviewRequired);
    if (result.status === 'out') {
      audit.injury = { ...(audit.injury || {}), status: 'out', playable: false,
        label: result.evidenceStatus === 'verified_official_inactive'
          ? 'official game-day inactive' : (audit.injury?.label || 'doubtful'),
        source: result.source || audit.injury?.source || 'official_availability' };
      audit.hardOut = true;
      // An inactive designation excludes the player, but does not resolve any
      // independent research/medical review requirement already on the audit.
      audit.reviewRequired = preserveReviewHold;
      audit.status = preserveReviewHold ? 'needs_individual_verification' : 'ineligible_medical_status';
      audit.decision = preserveReviewHold ? 'hold_from_final_picks_until_verified' : 'exclude';
      confirmedInactive++;
    } else if (result.status === 'active') {
      // The report plus ACT roster row establishes game-day roster presence only.
      // It is not medical clearance and cannot erase an existing verification hold.
      audit.reviewRequired = preserveReviewHold;
      audit.availabilityHold = Boolean(audit.availabilityHold || result.reviewRequired);
      audit.status = preserveReviewHold ? 'needs_individual_verification' : 'verified_with_official_source';
      audit.decision = preserveReviewHold ? 'hold_from_final_picks_until_verified'
        : 'eligible_for_candidate_generation_with_research_cautions';
      confirmedActive++;
    } else {
      audit.reviewRequired = true;
      audit.availabilityHold = true;
      unresolved++;
    }
  }
  return { applied: confirmedActive + confirmedInactive > 0, confirmedActive, confirmedInactive,
    unresolved, source: report?.url || null, fetchedAt: report?.fetchedAt || null };
}

async function resolveGameDayAvailability({ game, week, audits, rosterRows, kickoffIso, now = Date.now(), fetchImpl = fetch } = {}) {
  const kickoff = Date.parse(kickoffIso || game?.kickoff_iso || '');
  const minutesToKickoff = (kickoff - now) / 60000;
  if (!Number.isFinite(kickoff) || minutesToKickoff <= 0 || minutesToKickoff > SEARCH_LEAD_MS / 60000) {
    return { searched: false, reason: 'outside_game_day_search_window', confirmedActive: 0, confirmedInactive: 0 };
  }
  const gameId = String(game?.game_id || game?.id || '');
  const homeTeam = canonicalTeam(game?.home_team || game?.homeTeam);
  const awayTeam = canonicalTeam(game?.away_team || game?.awayTeam);
  const homeName = Adjudication.TEAM_NAMES[homeTeam]?.[0];
  const awayName = Adjudication.TEAM_NAMES[awayTeam]?.[0];
  if (!gameId || !homeName || !awayName) return { searched: false, reason: 'missing_game_identity' };

  const actualQuery = `site:nfl.com/news inactives "Week ${Number(week)}" "${awayName}" "${homeName}"`;
  const pollSlot = Math.floor(now / POLL_SLOT_MS);
  const queryKey = actualQuery + ' poll-slot:' + pollSlot + ' publisher-timestamp-v2';
  const cached = G.state.searchLog.find(row => row.gameId === gameId && row.query === queryKey && row.accepted);
  const cachedReport = cached?.sources?.find(source => source.kind === 'official_game_day_inactives')?.report;
  const cachedReportVerified = cachedReport?.ok === true &&
    cachedReport.sourceId === 'nfl_official' &&
    cachedReport.sourceTimestamp &&
    cachedReport.discoveryPublishedAt &&
    cachedReport.discoveryProvider === 'google_news_rss' &&
    computeOfficialInactiveReportSha256(cachedReport) === cachedReport.reportSha256;
  if (cachedReportVerified) return { searched: true, cached: true,
    ...applyOfficialInactiveReport({ audits, rosterRows, report: cachedReport, game, kickoffIso }) };

  const budget = G.canSearch({ gameId, query: queryKey });
  if (!budget.ok) return { searched: false, reason: budget.reason, confirmedActive: 0, confirmedInactive: 0 };
  const rssUrl = 'https://news.google.com/rss/search?q=' + encodeURIComponent(actualQuery) + '&hl=en-US&gl=US&ceid=US:en';
  try {
    const rss = await fetchImpl(rssUrl, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'GridironEdge/1.0 (official game-day availability)' } });
    if (!rss.ok) throw new Error('Google News RSS HTTP ' + rss.status);
    const kickoffMs = Date.parse(kickoffIso);
    const results = News.parseRss(await rss.text())
      .filter(item => /inactive/i.test(item.title))
      .filter(item => item.publishedAt && Number.isFinite(Date.parse(item.publishedAt)) &&
        new Date(item.publishedAt).getUTCFullYear() === 2026 && Date.parse(item.publishedAt) < kickoffMs)
      .sort((a, b) => Number(/nfl\\.com/i.test(b.source || '')) - Number(/nfl\\.com/i.test(a.source || '')))
      .slice(0, 8);
    for (const item of results) {
      const response = await fetchImpl(item.url, { redirect: 'follow', signal: AbortSignal.timeout(12000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GridironEdge/1.0)' } });
      if (!response.ok) continue;
      const html = await response.text();
      const fetchedAt = new Date().toISOString();
      const report = parseOfficialInactiveReport({ html, finalUrl: response.url || item.url,
        week, homeTeam, awayTeam, kickoffIso, fetchedAt,
        discoveryPublishedAt: item.publishedAt, discoveryProvider: 'google_news_rss',
        discoveryQuery: actualQuery, discoveredAt: new Date(now).toISOString() });
      if (!report.ok) continue;
      G.recordSearch({ gameId, query: queryKey, gsisId: null, resultUrl: report.url,
        sources: [{ kind: 'official_game_day_inactives', report }], publishedAt: item.publishedAt,
        kickoffIso, accepted: true });
      return { searched: true, cached: false, ...applyOfficialInactiveReport({ audits, rosterRows, report, game, kickoffIso }) };
    }
    G.recordSearch({ gameId, query: queryKey, resultUrl: results[0]?.url || null,
      sources: results.map(item => ({ title: item.title, url: item.url, publishedAt: item.publishedAt })),
      publishedAt: results[0]?.publishedAt || null, kickoffIso, accepted: false,
      rejectReason: results.length ? 'no_complete_official_pre_kickoff_inactive_report' : 'no_official_nfl_inactives_article_found' });
    return { searched: true, cached: false, confirmedActive: 0, confirmedInactive: 0,
      reason: results.length ? 'no_complete_official_report' : 'no_official_article_found' };
  } catch (error) {
    G.recordSearch({ gameId, query: queryKey, kickoffIso, accepted: false, rejectReason: 'search_or_fetch_failed: ' + String(error) });
    return { searched: true, error: String(error), confirmedActive: 0, confirmedInactive: 0 };
  }
}

module.exports = { normalizeName, canonicalTeam, parseOfficialInactiveReport, computeOfficialInactiveReportSha256, reconcileOfficialInactiveReport, applyOfficialInactiveReport, resolveGameDayAvailability };
