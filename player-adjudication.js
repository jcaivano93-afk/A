'use strict';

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

const OFFICIAL_HOSTS = new Set([
  'nfl.com', 'chiefs.com', 'chargers.com', 'raiders.com', 'broncos.com',
  'cowboys.com', 'giants.com', 'philadelphiaeagles.com', 'commanders.com',
  'ravens.com', 'bengals.com', 'clevelandbrowns.com', 'steelers.com',
  'texans.com', 'colts.com', 'jaguars.com', 'titansonline.com',
  'buffalobills.com', 'miamidolphins.com', 'patriots.com', 'newyorkjets.com',
  'atlantafalcons.com', 'carolinapanthers.com', 'chicagobears.com',
  'detroitlions.com', 'packers.com', 'vikings.com', 'saints.com',
  'buccaneers.com', 'therams.com', 'seahawks.com', '49ers.com', 'azcardinals.com', 'tennesseetitans.com',
]);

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
  return OFFICIAL_HOSTS.has(host) || host.endsWith('.nfl.com') ||
    [...OFFICIAL_HOSTS].some(domain => host.endsWith('.' + domain));
}

function containsPhrase(text, phrases) {
  return phrases.some(phrase => text.includes(phrase));
}

function adjudicateSources({ audit, sources, kickoffIso }) {
  const name = String(audit.name || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const team = String(audit.team || '').toUpperCase();
  const teamNames = TEAM_NAMES[team] || [];
  const kickoff = kickoffIso ? new Date(kickoffIso).getTime() : Infinity;
  const evidence = [];
  for (const source of sources || []) {
    const pageFetched = Boolean(source.fullText) && (!source.fetchStatus || source.fetchStatus === 'fetched');
    const text = cleanText(pageFetched ? source.fullText : '').toLowerCase();
    const published = source.publishedAt ? new Date(source.publishedAt).getTime() : NaN;
    const beforeKickoff = Number.isFinite(published) && published < kickoff;
    const nameIndex = name.length >= 5 ? text.indexOf(name) : -1;
    const nameMatch = nameIndex >= 0;
    const context = nameMatch ? text.split(/(?<=[.!?])\s+/).filter(sentence => sentence.includes(name)).join(' ') : '';
    const teamMatch = teamNames.some(t => text.includes(t)) || text.includes(team.toLowerCase());
    const host = hostOf(source.finalUrl || source.url);
    const official = isOfficialHost(host);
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
      title: source.title || null, url: source.finalUrl || source.url || null,
      host, source: source.source || host, publishedAt: source.publishedAt || null,
      official, pageFetched, nameMatch, teamMatch, beforeKickoff, finding,
      excerpt: String(source.fullText || source.snippet || '').slice(0, 700),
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
  const medicalBlocked = Boolean(out) || audit.injury?.status === 'out';
  const medicalUnknown = !audit.injury || !['available','out'].includes(audit.injury.status);
  const availabilityConfirmed = Boolean(available);
  const cleared = !medicalBlocked && unresolvedFlags.length === 0 && (!medicalUnknown || availabilityConfirmed);
  return {
    status: out ? 'confirmed_out' : (cleared ? 'verified_with_official_source' : 'unresolved'),
    cleared, medicalBlocked, availabilityConfirmed, evidence, resolvedFlags, unresolvedFlags,
    decision: out ? 'exclude' : (cleared ? 'eligible_for_candidate_generation_with_cautions' : 'hold_from_final_picks'),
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

async function fetchArticle(source, { fetchImpl = fetch } = {}) {
  try {
    const response = await fetchImpl(source.url, {
      redirect: 'follow', signal: AbortSignal.timeout(12000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GridironEdge/1.0)' },
    });
    if (!response.ok) return { ...source, fetchStatus: 'http_' + response.status };
    const html = await response.text();
    return { ...source, finalUrl: response.url || source.url, fullText: extractArticleText(html), fetchStatus: 'fetched' };
  } catch (error) {
    return { ...source, fetchStatus: 'fetch_failed', fetchError: String(error) };
  }
}

module.exports = { adjudicateSources, applyAdjudication, fetchArticle, extractArticleText, isOfficialHost, cleanText, TEAM_NAMES };
