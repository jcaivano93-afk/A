'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const G = require('./gaps');
const News = require('./player-news-search');
const Adjudication = require('./player-adjudication');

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

const SOURCE_ARTIFACT_DIR = '/tmp/gridiron-edge/game-day-source';

function buildOfficialSourceArtifactReference(bytes) {
  const body = Buffer.from(bytes);
  const digest = crypto.createHash('sha256').update(body).digest('hex');
  return { schemaVersion: 1, sha256: digest, bytes: body.length,
    pathname: 'gridiron-edge/game-day-source/' + digest + '.html',
    contentType: 'text/html; charset=utf-8', workflowRunId: process.env.GITHUB_RUN_ID || null };
}

function stageOfficialSourceArtifact(bytes) {
  const body = Buffer.from(bytes);
  const ref = buildOfficialSourceArtifactReference(body);
  fs.mkdirSync(SOURCE_ARTIFACT_DIR, { recursive: true });
  const file = path.join(SOURCE_ARTIFACT_DIR, ref.sha256 + '.html');
  if (fs.existsSync(file)) {
    const existing = fs.readFileSync(file);
    if (existing.length !== body.length || crypto.createHash('sha256').update(existing).digest('hex') !== ref.sha256)
      throw new Error('Existing staged NFL source artifact does not match its content address.');
  } else fs.writeFileSync(file, body, { flag: 'wx' });
  return ref;
}

async function readOfficialSourceArtifact(ref, { readArtifactImpl } = {}) {
  if (!ref || ref.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(String(ref.sha256 || '')) ||
      !Number.isInteger(Number(ref.bytes)) || Number(ref.bytes) <= 0 ||
      ref.pathname !== 'gridiron-edge/game-day-source/' + ref.sha256 + '.html')
    throw new Error('Invalid NFL source artifact reference.');
  const localFile = path.join(SOURCE_ARTIFACT_DIR, ref.sha256 + '.html');
  let body;
  if (fs.existsSync(localFile)) body = fs.readFileSync(localFile);
  else if (typeof readArtifactImpl === 'function') body = Buffer.from(await readArtifactImpl(ref));
  else {
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    if (!token) throw new Error('Private Blob token unavailable for NFL source artifact verification.');
    const { get } = require('@vercel/blob');
    const result = await get(ref.pathname, { access: 'private', token, useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) throw new Error('Durable NFL source artifact is unavailable.');
    body = Buffer.from(await new Response(result.stream).arrayBuffer());
  }
  const digest = crypto.createHash('sha256').update(body).digest('hex');
  if (body.length !== Number(ref.bytes) || digest !== ref.sha256)
    throw new Error('NFL source artifact failed independent SHA-256 or byte-count verification.');
  return body;
}

function officialInactiveIntegrityPayload(report) {
  const teams = [canonicalTeam(report.homeTeam), canonicalTeam(report.awayTeam)];
  const inactiveByTeam = {};
  const inactiveCounts = {};
  const inactiveDisplayNamesByTeam = {};
  for (const team of teams) {
    inactiveByTeam[team] = report.inactiveByTeam?.[team];
    inactiveCounts[team] = report.inactiveCounts?.[team];
    inactiveDisplayNamesByTeam[team] = report.inactiveDisplayNamesByTeam?.[team];
  }
  return JSON.stringify({
    source: report.source, url: report.url, title: report.title,
    sourceSha256: report.sourceSha256, sourceArtifact: report.sourceArtifact,
    week: Number(report.week), homeTeam: teams[0], awayTeam: teams[1],
    publisherPublishedAt: report.publisherPublishedAt, discoveredAt: report.discoveredAt, fetchedAt: report.fetchedAt,
    inactiveByTeam, inactiveCounts, inactiveDisplayNamesByTeam,
  });
}

function computeOfficialInactiveReportSha256(report) {
  return crypto.createHash('sha256').update(officialInactiveIntegrityPayload(report)).digest('hex');
}


function extractOfficialPublisherPublishedAt(html, finalUrl) {
  const source = String(html || '');
  const normalizeArticleUrl = value => {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || !['nfl.com', 'www.nfl.com'].includes(url.hostname.toLowerCase())) return null;
      url.hash = '';
      url.search = '';
      url.pathname = url.pathname.replace(/\/+$/, '') || '/';
      return url.toString();
    } catch { return null; }
  };
  const expectedUrl = normalizeArticleUrl(finalUrl);
  if (!expectedUrl) return null;
  const readAttribute = (tag, name) => {
    const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(['\"])(.*?)\\1", "i"));
    return match?.[2] || '';
  };
  const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString() : null;

  for (const scriptMatch of source.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(scriptMatch[1]);
      const pending = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (pending.length) {
        const value = pending.pop();
        if (!value || typeof value !== 'object') continue;
        const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
        const isArticle = types.some(type => ['NewsArticle', 'Article', 'BlogPosting'].includes(type));
        const mainEntityUrl = typeof value.mainEntityOfPage === 'string'
          ? value.mainEntityOfPage : value.mainEntityOfPage?.['@id'];
        const articleUrl = normalizeArticleUrl(value.url || mainEntityUrl);
        if (isArticle && articleUrl === expectedUrl) {
          const published = validDate(value.datePublished);
          if (published) return published;
        }
        pending.push(...Object.values(value).filter(item => item && typeof item === 'object'));
      }
    } catch {}
  }

  const canonicalMatches = [...source.matchAll(/<(?:link|meta)\b[^>]*>/gi)].some(match => {
    const tag = match[0];
    const rel = readAttribute(tag, 'rel').toLowerCase().split(/\s+/);
    const property = (readAttribute(tag, 'property') || readAttribute(tag, 'name')).toLowerCase();
    const candidate = rel.includes('canonical') ? readAttribute(tag, 'href')
      : property === 'og:url' ? readAttribute(tag, 'content') : '';
    return candidate && normalizeArticleUrl(candidate) === expectedUrl;
  });
  if (!canonicalMatches) return null;
  for (const tagMatch of source.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = tagMatch[0];
    const key = (readAttribute(tag, 'property') || readAttribute(tag, 'name') ||
      readAttribute(tag, 'itemprop')).toLowerCase();
    if (key !== 'article:published_time') continue;
    const published = validDate(readAttribute(tag, 'content'));
    if (published) return published;
  }
  return null;
}

function parseListItem(value) {
  let item = stripHtml(value).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  item = item.replace(/\s*\([^)]*\)\s*$/, '').trim();
  item = item.replace(/^(?:QB|RB|WR|TE|OL|DL|DE|DT|LB|CB|S|P|K|G|T|C|OT|OG|FB|LS|DB|EDGE|OLB|ILB|NT)\s+/i, '');
  return item;
}

function parseOfficialInactiveReport({ html, finalUrl, week, homeTeam, awayTeam, kickoffIso, fetchedAt, discoveredAt, sourceArtifact }) {
  const host = (() => { try { return new URL(finalUrl).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } })();
  if (!['nfl.com', 'www.nfl.com'].includes(host)) return { ok: false, reason: 'not_official_nfl_host' };
  const source = String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const titleMatch = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripHtml(titleMatch?.[1] || '');
  const plain = stripHtml(source);
  if (!/inactive/i.test(title + ' ' + finalUrl)) return { ok: false, reason: 'not_an_inactives_article' };
  if (!new RegExp('\\bweek\\s+' + Number(week) + '\\b', 'i').test(title + ' ' + plain.slice(0, 12000))) {
    return { ok: false, reason: 'wrong_or_unverified_week' };
  }
  const kickoff = Date.parse(kickoffIso || '');
  const fetched = Date.parse(fetchedAt || '');
  const publisherPublishedAt = extractOfficialPublisherPublishedAt(html, finalUrl);
  if (!publisherPublishedAt) return { ok: false, reason: 'missing_nfl_publisher_publication_timestamp' };
  const published = Date.parse(publisherPublishedAt);
  if (!Number.isFinite(kickoff) || !Number.isFinite(fetched) || fetched >= kickoff) {
    return { ok: false, reason: 'not_fetched_before_kickoff' };
  }
  if (!Number.isFinite(published) || new Date(published).getUTCFullYear() !== 2026 || published >= kickoff) {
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
  sourceArtifact = sourceArtifact || stageOfficialSourceArtifact(Buffer.from(String(html || '')));
  const sourceSha256 = crypto.createHash('sha256').update(Buffer.from(String(html || ''))).digest('hex');
  if (!sourceArtifact || sourceArtifact.sha256 !== sourceSha256 || Number(sourceArtifact.bytes) !== Buffer.byteLength(String(html || '')) ||
      sourceArtifact.pathname !== 'gridiron-edge/game-day-source/' + sourceSha256 + '.html')
    return { ok: false, reason: 'missing_or_mismatched_source_artifact' };
  const report = {
    ok: true, complete: true, source: 'NFL.com official game-day inactive report',
    title, url: finalUrl, publisherPublishedAt: new Date(published).toISOString(),
    discoveredAt: Number.isFinite(Date.parse(discoveredAt || '')) ? new Date(discoveredAt).toISOString() : null,
    fetchedAt: new Date(fetched).toISOString(), sourceSha256, sourceArtifact,
    week: Number(week), homeTeam: String(homeTeam).toUpperCase(), awayTeam: String(awayTeam).toUpperCase(),
    inactiveByTeam, inactiveDisplayNamesByTeam,
    inactiveCounts: Object.fromEntries(Object.entries(inactiveByTeam).map(([team, names]) => [team, names.length])),
  };
  report.reportSha256 = computeOfficialInactiveReportSha256(report);
  return report;
}

function reconcileOfficialInactiveReport({ report, game, player, rosterRows = [], primaryAvailability = null, sourceArtifactBytes = null, identityEvidence = null } = {}) {
  const provenance = {
    source: report?.source || null,
    sourceUrl: report?.url || null,
    sourceTitle: report?.title || null,
    sourcePublishedAt: report?.publisherPublishedAt || null,
    sourceFetchedAt: report?.fetchedAt || null,
    sourceSha256: report?.sourceSha256 || null,
    sourceArtifact: report?.sourceArtifact || null,
  };
  const unknown = (evidenceStatus, extra = {}) => ({
    status: 'unknown', evidenceStatus, reviewRequired: evidenceStatus !== 'incomplete_report',
    conflicts: [], ...provenance, ...extra,
  });
  if (!report?.ok || report.complete !== true ||
      !report.inactiveByTeam || typeof report.inactiveByTeam !== 'object') {
    return unknown('incomplete_report', { reviewRequired: true });
  }

  let sourceHost = '', sourceProtocol = '';
  try {
    const sourceUrl = new URL(report.url || '');
    sourceHost = sourceUrl.hostname.toLowerCase();
    sourceProtocol = sourceUrl.protocol;
  } catch {}
  if (sourceProtocol !== 'https:' || (!['nfl.com', 'www.nfl.com'].includes(sourceHost))) {
    return unknown('unverified_official_source', { reviewRequired: true });
  }
  if (!/^[a-f0-9]{64}$/i.test(String(report.sourceSha256 || '')) ||
      !/^[a-f0-9]{64}$/i.test(String(report.reportSha256 || '')) ||
      !report.sourceArtifact || report.sourceArtifact.sha256 !== report.sourceSha256 ||
      report.sourceArtifact.pathname !== 'gridiron-edge/game-day-source/' + report.sourceSha256 + '.html' ||
      !Number.isInteger(Number(report.sourceArtifact.bytes)) || Number(report.sourceArtifact.bytes) <= 0 ||
      !sourceArtifactBytes || Buffer.byteLength(sourceArtifactBytes) !== Number(report.sourceArtifact.bytes) ||
      crypto.createHash('sha256').update(Buffer.from(sourceArtifactBytes)).digest('hex') !== report.sourceSha256) {
    return unknown('invalid_source_integrity', { reviewRequired: true });
  }
  if (computeOfficialInactiveReportSha256(report) !== String(report.reportSha256).toLowerCase()) {
    return unknown('invalid_source_integrity', { reviewRequired: true });
  }

  const kickoff = Date.parse(game?.kickoffIso || game?.kickoff_iso || '');
  const published = Date.parse(report.publisherPublishedAt || '');
  const fetched = Date.parse(report.fetchedAt || '');
  if (!Number.isFinite(kickoff) || !Number.isFinite(published) || !Number.isFinite(fetched) ||
      fetched < published) {
    return unknown('invalid_source_timestamp', { reviewRequired: true });
  }
  if (published >= kickoff || fetched >= kickoff) {
    return unknown('not_pregame_evidence', { reviewRequired: true });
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
  const gsisId = String(player?.gsis_id || '').trim();
  const espnId = String(player?.espn_id || '').trim();
  if (!name || !gsisId || !espnId) {
    return unknown('missing_player_identity', { reviewRequired: true });
  }
  if (identityEvidence?.status !== 'verified' ||
      String(identityEvidence.gsisId || '') !== gsisId ||
      String(identityEvidence.espnId || '') !== espnId ||
      canonicalTeam(identityEvidence.team) !== team ||
      normalizeName(identityEvidence.name) !== name ||
      !identityEvidence.dateOfBirth) {
    return unknown('independent_player_identity_unverified', { reviewRequired: true });
  }

  const namedRows = (rosterRows || []).filter(row =>
    Number(row.season) === Number(game?.season || 2026) && Number(row.week) === week &&
    canonicalTeam(row.team) === team && normalizeName(row.full_name || row.name) === name);
  const validRosterSource = row => {
    let parsed;
    try { parsed = new URL(row.sourceUrl || ''); } catch { return false; }
    const sourceTimestamp = Date.parse(row.sourceTimestamp || '');
    const fetchedAt = Date.parse(row.fetchedAt || '');
    const expectedPath = `/apis/site/v2/sports/football/nfl/teams/${String(row.sourceTeamId || '')}/roster`;
    return row.source === 'ESPN NFL team roster API' &&
      parsed.protocol === 'https:' && parsed.hostname === 'site.api.espn.com' &&
      parsed.pathname === expectedPath && parsed.searchParams.get('limit') === '500' &&
      row.sourceTeam === team && canonicalTeam(row.sourceTeam) === team &&
      String(row.sourceTeamId || '').trim() !== '' &&
      Number.isFinite(sourceTimestamp) && Number.isFinite(fetchedAt) &&
      sourceTimestamp <= fetchedAt + 60000 && sourceTimestamp < kickoff && fetchedAt < kickoff &&
      kickoff - sourceTimestamp <= SEARCH_LEAD_MS && kickoff - fetchedAt <= SEARCH_LEAD_MS;
  };
  if (namedRows.some(row => !validRosterSource(row))) {
    return unknown('invalid_or_stale_independent_roster_source', { reviewRequired: true });
  }
  const candidates = namedRows;
  const listedInactiveForTeam = Array.isArray(report.inactiveByTeam[team]) &&
    report.inactiveByTeam[team].some(value => normalizeName(value) === name);
  // NFL.com lists names, not player IDs. The fresh ESPN roster cross-check
  // validates the registry's GSIS-to-ESPN mapping, but cannot disambiguate a
  // name-only inactive listing when that name belongs to multiple team players.
  if (listedInactiveForTeam && candidates.length > 1) {
    return unknown('ambiguous_player_match', { reviewRequired: true });
  }
  const identityRows = candidates.filter(row => String(row.gsis_id || '') === gsisId &&
    String(row.espn_id || '') === espnId &&
    row.identityMappingStatus === 'verified_independent_name_dob_team' &&
    row.identityEvidence?.status === 'verified' &&
    String(row.identityEvidence.gsisId || '') === gsisId &&
    String(row.identityEvidence.espnId || '') === espnId &&
    String(row.identityEvidence.dateOfBirth || '') === String(identityEvidence.dateOfBirth || ''));
  if (identityRows.length > 1) {
    return unknown('ambiguous_player_match', { reviewRequired: true });
  }
  if (candidates.length === 1 && identityRows.length === 0) {
    return unknown('roster_identity_mismatch', { reviewRequired: true });
  }
  const roster = identityRows[0];
  if (!roster) {
    return unknown('missing_roster_identity', { reviewRequired: true });
  }
  if (String(roster.gsis_id || '') !== gsisId || String(roster.espn_id || '') !== espnId ||
      roster.identityMappingStatus !== 'verified_independent_name_dob_team') {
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
      matchedBy: 'independent_nfl_espn_gsis_name_dob_team_match',
      rosterStatus: String(roster.status || '').toUpperCase() || null,
      rosterSource: { source: roster.source, sourceUrl: roster.sourceUrl,
        sourceTimestamp: roster.sourceTimestamp, fetchedAt: roster.fetchedAt,
        espnId: roster.espn_id, team: roster.sourceTeam, teamId: roster.sourceTeamId,
        rosterGroup: roster.rosterGroup, identityMappingStatus: roster.identityMappingStatus, gsisId: roster.gsis_id, dateOfBirth: identityEvidence.dateOfBirth, identityEvidence },
      ...provenance,
    };
  }

  if (primaryStatus === 'doubtful') {
    return { status: 'out', evidenceStatus: 'primary_doubtful', reviewRequired: false,
      conflicts, matchedBy: 'independent_nfl_espn_gsis_name_dob_team_match',
      rosterStatus: String(roster.status || '').toUpperCase() || null,
      rosterSource: { source: roster.source, sourceUrl: roster.sourceUrl,
        sourceTimestamp: roster.sourceTimestamp, fetchedAt: roster.fetchedAt,
        espnId: roster.espn_id, team: roster.sourceTeam, teamId: roster.sourceTeamId,
        rosterGroup: roster.rosterGroup, identityMappingStatus: roster.identityMappingStatus, gsisId: roster.gsis_id, dateOfBirth: identityEvidence.dateOfBirth, identityEvidence }, ...provenance };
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
    matchedBy: 'independent_nfl_espn_gsis_name_dob_team_match',
    rosterStatus, rosterSource: { source: roster.source, sourceUrl: roster.sourceUrl,
      sourceTimestamp: roster.sourceTimestamp, fetchedAt: roster.fetchedAt,
      espnId: roster.espn_id, team: roster.sourceTeam, teamId: roster.sourceTeamId,
      rosterGroup: roster.rosterGroup, identityMappingStatus: roster.identityMappingStatus, gsisId: roster.gsis_id, dateOfBirth: identityEvidence.dateOfBirth, identityEvidence }, ...provenance,
  };
}

function applyOfficialInactiveReport({ audits = [], rosterRows = [], report, game, kickoffIso, sourceArtifactBytes = null, identityEvidenceByGsis = {} }) {
  let confirmedActive = 0, confirmedInactive = 0, unresolved = 0;
  for (const audit of audits) {
    const result = reconcileOfficialInactiveReport({
      report, game: { ...game, week: game?.week, kickoffIso: kickoffIso || game?.kickoff_iso || game?.kickoffIso },
      player: { gsis_id: audit.gsis_id, espn_id: audit.espn_id, name: audit.name, team: audit.team },
      rosterRows, primaryAvailability: audit.injury, sourceArtifactBytes, identityEvidence: identityEvidenceByGsis[String(audit.gsis_id)] || null,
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

async function resolveGameDayAvailability({ game, week, audits, rosterRows, kickoffIso, now = Date.now(), fetchImpl = fetch, readArtifactImpl, identityEvidenceByGsis = {} } = {}) {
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
  const queryKey = actualQuery + ' poll-slot:' + pollSlot;
  const cached = G.state.searchLog.find(row => row.gameId === gameId && row.query === queryKey && row.accepted);
  const cachedReport = cached?.sources?.find(source => source.kind === 'official_game_day_inactives')?.report;
  if (cachedReport?.ok) {
    try {
      const sourceArtifactBytes = await readOfficialSourceArtifact(cachedReport.sourceArtifact, { readArtifactImpl });
      const verifiedReport = parseOfficialInactiveReport({
        html: sourceArtifactBytes.toString('utf8'), finalUrl: cachedReport.url,
        week: cachedReport.week, homeTeam: cachedReport.homeTeam, awayTeam: cachedReport.awayTeam,
        kickoffIso: kickoffIso || game?.kickoff_iso || game?.kickoffIso,
        fetchedAt: cachedReport.fetchedAt, discoveredAt: cachedReport.discoveredAt,
        sourceArtifact: cachedReport.sourceArtifact,
      });
      if (!verifiedReport.ok || verifiedReport.reportSha256 !== cachedReport.reportSha256) {
        throw new Error('Cached NFL source artifact does not reproduce the stored publisher report.');
      }
      return { searched: true, cached: true, ...applyOfficialInactiveReport({ audits, rosterRows, report: verifiedReport, game, kickoffIso, sourceArtifactBytes, identityEvidenceByGsis }) };
    } catch (error) {
      const unresolved = applyOfficialInactiveReport({ audits, rosterRows, report: null, game, kickoffIso, identityEvidenceByGsis });
      return { searched: true, cached: true, ...unresolved, reason: 'cached_source_artifact_unavailable_or_invalid', error: String(error) };
    }
  }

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
      const sourceArtifactBytes = Buffer.from(await response.arrayBuffer());
      const html = sourceArtifactBytes.toString('utf8');
      const fetchedAt = new Date().toISOString();
      const sourceArtifact = stageOfficialSourceArtifact(sourceArtifactBytes);
      const report = parseOfficialInactiveReport({ html, finalUrl: response.url || item.url,
        week, homeTeam, awayTeam, kickoffIso, fetchedAt, discoveredAt: item.publishedAt, sourceArtifact });
      if (!report.ok) continue;
      G.recordSearch({ gameId, query: queryKey, gsisId: null, resultUrl: report.url,
        sources: [{ kind: 'official_game_day_inactives', report }], publishedAt: item.publishedAt,
        kickoffIso, accepted: true });
      return { searched: true, cached: false, ...applyOfficialInactiveReport({ audits, rosterRows, report, game, kickoffIso, sourceArtifactBytes, identityEvidenceByGsis }) };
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

module.exports = { normalizeName, canonicalTeam, extractOfficialPublisherPublishedAt, buildOfficialSourceArtifactReference, stageOfficialSourceArtifact, readOfficialSourceArtifact, parseOfficialInactiveReport, computeOfficialInactiveReportSha256, reconcileOfficialInactiveReport, applyOfficialInactiveReport, resolveGameDayAvailability };
