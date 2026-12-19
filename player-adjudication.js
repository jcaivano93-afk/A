'use strict';

const crypto = require('crypto');
const SourceRegistry = require('./source-registry');

const TEAM_NAMES = {
  ARI: ['arizona cardinals', 'cardinals'], ATL: ['atlanta falcons', 'falcons'],
  BAL: ['baltimore ravens', 'ravens'], BUF: ['buffalo bills', 'bills'],
  CAR: ['carolina panthers', 'panthers'], CHI: ['chicago bears', 'bears'],
  CIN: ['cincinnati bengals', 'bengals'], CLE: ['cleveland browns', 'browns'],
  DAL: ['dallas cowboys', 'cowboys'], DEN: ['denver broncos', 'broncos'],
  DET: ['detroit lions', 'lions'], GB: ['green bay packers', 'packers'],
  HOU: ['houston texans', 'texans'], IND: ['indianapolis colts', 'colts'],
  JAX: ['jacksonville jaguars', 'jaguars'], KC: ['kansas city chiefs', 'chiefs'],
  LV: ['las vegas raiders', 'raiders'], LAC: ['los angeles chargers', 'chargers'],
  LAR: ['los angeles rams', 'rams'], MIA: ['miami dolphins', 'dolphins'],
  MIN: ['minnesota vikings', 'vikings'], NE: ['new england patriots', 'patriots'],
  NO: ['new orleans saints', 'saints'], NYG: ['new york giants', 'giants'],
  NYJ: ['new york jets', 'jets'], PHI: ['philadelphia eagles', 'eagles'],
  PIT: ['pittsburgh steelers', 'steelers'], SEA: ['seattle seahawks', 'seahawks'],
  SF: ['san francisco 49ers', '49ers'], TB: ['tampa bay buccaneers', 'buccaneers'],
  TEN: ['tennessee titans', 'titans'], WAS: ['washington commanders', 'commanders'],
};



function cleanText(value) {
  return String(value || '').replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ').trim();
}

function extractArticleText(html) {
  const source = String(html || '');
  const blocks = [];
  for (const match of source.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:description|description)["'][^>]+content=["']([^"']+)["'][^>]*>/gi)) blocks.push(match[1]);
  for (const match of source.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:description|description)["'][^>]*>/gi)) blocks.push(match[1]);
  for (const match of source.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)) blocks.push(match[1]);
  for (const match of source.matchAll(/<(?:article|main)[^>]*>([\s\S]*?)<\/(?:article|main)>/gi)) blocks.push(match[1]);
  if (!blocks.length) blocks.push(source);
  return cleanText(blocks.join(' ')).slice(0, 24000);
}

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

function isOfficialHost(host) {
  const raw = String(host || '');
  const url = raw.includes('://') ? raw : 'https://' + raw;
  return SourceRegistry.isTrustedSource('availability', 'nfl_official', url) ||
    SourceRegistry.isTrustedSource('availability', 'team_official', url);
}

function containsPhrase(text, phrases) {
  return phrases.some(phrase => text.includes(phrase));
}

function adjudicateSources({ audit, sources, kickoffIso }) {
  const name = String(audit.name || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const team = String(audit.team || '').toUpperCase();
  const teamNames = TEAM_NAMES[team] || [];
  const evidence = [];
  for (const source of sources || []) {
    const pageFetched = Boolean(source.fullText) && (!source.fetchStatus || source.fetchStatus === 'fetched');
    const text = cleanText(pageFetched ? source.fullText : '').toLowerCase();
    const url = source.finalUrl || source.url || null;
    const host = hostOf(url);
    const normalizedEvidence = SourceRegistry.normalizeEvidenceRecord({
      sourceId: SourceRegistry.inferSourceIdFromUrl(url),
      category: 'availability',
      sourceUrl: url,
      sourceTimestamp: source.sourceTimestamp || null,
      retrievedAt: source.retrievedAt || source.fetchedAt || null,
      discoveryProvider: source.discoveryProvider || null,
      discoveryQuery: source.discoveryQuery || null,
      discoveredAt: source.discoveredAt || null,
      discoveryPublishedAt: source.discoveryPublishedAt || null,
      contentFetched: pageFetched,
      contentSha256: source.contentSha256 || null,
      teamCode: team,
      sourceRole: source.sourceRole || null,
      rawValue: { title: source.title || null, text: source.fullText || null },
    }, { kickoffIso, targetTeamCode: team });
    const beforeKickoff = normalizedEvidence.pregameEligible === true;
    const official = normalizedEvidence.trustStatus === 'trusted' &&
      ['nfl_official', 'team_official'].includes(normalizedEvidence.sourceId);
    const nameIndex = name.length >= 5 ? text.indexOf(name) : -1;
    const nameMatch = nameIndex >= 0;
    const context = nameMatch ? text.split(/(?<=[.!?])\s+/).filter(sentence => sentence.includes(name)).join(' ') : '';
    const teamMatch = teamNames.some(t => text.includes(t)) || text.includes(team.toLowerCase());
    const outSignal = containsPhrase(context, ['ruled out', 'will not play', 'inactive for', 'placed on injured reserve', 'placed on ir', 'season ending injured reserve', 'suspended for']);
    const activeSignal = containsPhrase(context, ['will play', 'expected to play', 'active for sunday', 'active for monday', 'active for thursday', 'active for saturday', 'active for the game', 'will be active', 'cleared to play', 'activated from injured reserve', 'elevated to the active roster', 'elevated from the practice squad']) || (context.includes('elevated') && (context.includes('practice squad') || context.includes('active roster'))) || (context.includes('activated') && context.includes('injured reserve'));
    const roleSignal = containsPhrase(context, ['will start', 'expected to start', 'named the starter', 'will serve as the starter', 'starting running back', 'starting wide receiver', 'starting tight end']);
    const practiceSignal = containsPhrase(context, ['full participant', 'full practice', 'returned to practice']);
    const identityAndTime = pageFetched && nameMatch && teamMatch && beforeKickoff;
    let finding = 'no_decisive_status';
    if (identityAndTime && official && outSignal) finding = 'official_out';
    else if (identityAndTime && official && activeSignal) finding = 'official_available_or_elevated';
    else if (identityAndTime && official && roleSignal) finding = 'official_role_confirmation';
    else if (identityAndTime && official && practiceSignal) finding = 'official_practice_update_only';
    evidence.push({
      title: source.title || null, url,
      host, source: source.source || host,
      sourceId: normalizedEvidence.sourceId, sourceRole: normalizedEvidence.sourceRole,
      sourceTimestamp: normalizedEvidence.sourceTimestamp,
      publishedAt: normalizedEvidence.sourceTimestamp,
      retrievedAt: normalizedEvidence.retrievedAt,
      discoveryProvider: source.discoveryProvider || null,
      discoveryQuery: source.discoveryQuery || null,
      discoveredAt: source.discoveredAt || null,
      discoveryPublishedAt: source.discoveryPublishedAt || null,
      discoveryTimingStatus: normalizedEvidence.discoveryTimingStatus,
      trustStatus: normalizedEvidence.trustStatus,
      verificationStatus: normalizedEvidence.verificationStatus,
      contentSha256: source.contentSha256 || null,
      pregameEligible: normalizedEvidence.pregameEligible,
      official, pageFetched, nameMatch, teamMatch, beforeKickoff, finding,
      excerpt: String(source.fullText || '').slice(0, 700),
    });
  }

  const decisive = evidence.filter(e => e.official && e.nameMatch && e.teamMatch && e.beforeKickoff);
  const out = decisive.find(e => e.finding === 'official_out');
  const available = decisive.find(e => e.finding === 'official_available_or_elevated');
  const role = decisive.find(e => e.finding === 'official_role_confirmation');
  const practice = decisive.find(e => e.finding === 'official_practice_update_only');
  const resolvedFlags = [];
  const unresolvedFlags = [];
  for (const flag of audit.flags || []) {
    if (flag.severity !== 'review' && flag.severity !== 'block') {
      resolvedFlags.push({ code: flag.code, resolved: true, reason: 'context-only flag; not a verification blocker' });
      continue;
    }
    let resolved = false, reason = null;
    if (flag.code === 'no_current_injury_record' && available) {
      resolved = true; reason = 'official pre-kickoff source explicitly confirms game availability';
    } else if (flag.code === 'questionable_medical_status' && available) {
      resolved = true; reason = 'official pre-kickoff source explicitly confirms game availability';
    } else if (flag.code === 'team_change' && (available || role)) {
      resolved = true; reason = 'official source confirms current-team availability/role';
    } else if (flag.code === 'return_after_absence' && available) {
      resolved = true; reason = 'official source explicitly confirms game availability after absence';
    } else if (flag.code === 'depth_chart_change_or_depth' && role) {
      resolved = true; reason = 'official source confirms starting role';
    } else if (flag.code === 'low_recent_snap_share' && role) {
      resolved = true; reason = 'official source confirms current starting role; retain low-snap history as a caution';
    } else if (flag.code === 'short_history' && available) {
      resolved = true; reason = 'official source confirms current game availability; small statistical sample remains a projection limitation';
    }
    const item = { code: flag.code, resolved, reason };
    (resolved ? resolvedFlags : unresolvedFlags).push(item);
  }
  const medicalStatus = String(audit.injury?.status || '').toLowerCase();
  // The product's availability policy treats both OUT and DOUBTFUL as excluded.
  // Keep the original designation on audit.injury; do not let a positive article
  // silently promote a doubtful player into the candidate pool.
  const doubtfulExcluded = medicalStatus === 'doubtful';
  const medicalBlocked = Boolean(out) || ['out', 'doubtful'].includes(medicalStatus);
  const medicalUnknown = !audit.injury || !['available','out'].includes(medicalStatus);
  const availabilityConfirmed = Boolean(available);
  const cleared = !medicalBlocked && unresolvedFlags.length === 0 && (!medicalUnknown || availabilityConfirmed);
  const excludedMedicalStatus = Boolean(out) || doubtfulExcluded;
  return {
    status: excludedMedicalStatus ? 'confirmed_out' : (cleared ? 'verified_with_official_source' : 'unresolved'),
    medicalStatus: medicalStatus || null,
    cleared, medicalBlocked, availabilityConfirmed, evidence, resolvedFlags, unresolvedFlags,
    decision: excludedMedicalStatus ? 'exclude' : (cleared ? 'eligible_for_candidate_generation_with_cautions' : 'hold_from_final_picks'),
    cautions: [
      ...(practice ? ['Practice participation alone does not confirm game availability.'] : []),
      ...(available && audit.gamesInStudy < 3 ? ['Availability verified; the limited statistical sample still weakens projection reliability.'] : []),
      ...(!evidence.some(e => e.official) ? ['No official-team/NFL source was retrieved.'] : []),
    ],
  };
}

function applyAdjudication(audit, adjudication) {
  audit.adjudication = adjudication;
  audit.resolvedFlags = adjudication.resolvedFlags;
  audit.unresolvedFlags = adjudication.unresolvedFlags;
  if (adjudication.status === 'confirmed_out') {
    audit.hardOut = true;
    audit.reviewRequired = false;
    audit.injury = { ...(audit.injury || {}), playable: false, label: 'out', source: 'official_player_adjudication' };
    audit.status = 'ineligible_medical_status';
    audit.decision = 'exclude';
  } else if (adjudication.cleared) {
    if (adjudication.availabilityConfirmed) audit.injury = { ...(audit.injury || {}), playable: true, status: 'available', label: 'verified active', source: 'official_player_adjudication' };
    audit.reviewRequired = false;
    audit.status = 'verified_with_official_source';
    audit.decision = 'eligible_for_candidate_generation_with_cautions';
  } else {
    audit.reviewRequired = true;
    audit.status = 'needs_individual_verification';
    audit.decision = 'hold_from_final_picks_until_verified';
  }
  return audit;
}

async function fetchArticle(source, { fetchImpl = fetch, kickoffIso = null } = {}) {
  try {
    const response = await fetchImpl(source.url, {
      redirect: 'follow', signal: AbortSignal.timeout(12000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GridironEdge/1.0)' },
    });
    if (!response.ok) return { ...source, fetchStatus: 'http_' + response.status };
    const rawBytes = Buffer.from(await response.arrayBuffer());
    const html = rawBytes.toString('utf8');
    const finalUrl = response.url || source.url;
    const fetchedAt = new Date().toISOString();
    const sourceTimestamp = SourceRegistry.extractPublisherTimestamp(html);
    const contentSha256 = crypto.createHash('sha256').update(rawBytes).digest('hex');
    const sourceId = SourceRegistry.inferSourceIdFromUrl(finalUrl);
    const normalizedEvidence = SourceRegistry.normalizeEvidenceRecord({
      sourceId, category: 'availability', sourceUrl: finalUrl,
      sourceTimestamp, retrievedAt: fetchedAt,
      discoveryProvider: source.discoveryProvider || 'google_news_rss',
      discoveryQuery: source.discoveryQuery || null,
      discoveredAt: source.discoveredAt || null,
      discoveryPublishedAt: source.discoveryPublishedAt || null,
      contentFetched: true, contentSha256,
      teamCode: source.teamCode || null,
      rawValue: { title: source.title || null },
    }, { kickoffIso, targetTeamCode: source.teamCode || null });
    return {
      ...source, finalUrl, fullText: extractArticleText(html), fetchStatus: 'fetched',
      sourceId: normalizedEvidence.sourceId, sourceRole: normalizedEvidence.sourceRole,
      category: 'availability', sourceTimestamp: normalizedEvidence.sourceTimestamp,
      publishedAt: normalizedEvidence.sourceTimestamp, fetchedAt, retrievedAt: fetchedAt,
      discoveryProvider: source.discoveryProvider || 'google_news_rss',
      discoveryQuery: source.discoveryQuery || null,
      discoveredAt: source.discoveredAt || null,
      discoveryPublishedAt: source.discoveryPublishedAt || null,
      contentFetched: true, contentSha256,
      trustStatus: normalizedEvidence.trustStatus,
      verificationStatus: normalizedEvidence.verificationStatus,
      pregameEligible: normalizedEvidence.pregameEligible,
    };
  } catch (error) {
    return { ...source, fetchStatus: 'fetch_failed', fetchError: String(error) };
  }
}

module.exports = { adjudicateSources, applyAdjudication, fetchArticle, extractArticleText, isOfficialHost, cleanText, TEAM_NAMES };
