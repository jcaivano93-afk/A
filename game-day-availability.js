'use strict';

const crypto = require('crypto');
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

function parseListItem(value) {
  let item = stripHtml(value).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  item = item.replace(/\s*\([^)]*\)\s*$/, '').trim();
  item = item.replace(/^(?:QB|RB|WR|TE|OL|DL|DE|DT|LB|CB|S|P|K|G|T|C|OT|OG|FB|LS|DB|EDGE|OLB|ILB|NT)\s+/i, '');
  return item;
}

function parseOfficialInactiveReport({ html, finalUrl, week, homeTeam, awayTeam, kickoffIso, fetchedAt, publishedAt }) {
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
  const kickoff = Date.parse(kickoffIso || '');
  const fetched = Date.parse(fetchedAt || '');
  const published = Date.parse(publishedAt || '');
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
  const sourceSha256 = crypto.createHash('sha256').update(source).digest('hex');
  return {
    ok: true, complete: true, source: 'NFL.com official game-day inactive report',
    title, url: finalUrl, publishedAt: new Date(published).toISOString(), fetchedAt: new Date(fetched).toISOString(), sourceSha256,
    week: Number(week), homeTeam: String(homeTeam).toUpperCase(), awayTeam: String(awayTeam).toUpperCase(),
    inactiveByTeam, inactiveDisplayNamesByTeam,
    inactiveCounts: Object.fromEntries(Object.entries(inactiveByTeam).map(([team, names]) => [team, names.length])),
  };
}

function applyOfficialInactiveReport({ audits = [], rosterRows = [], report }) {
  if (!report?.ok || report.complete !== true) return { applied: false, reason: 'no_complete_official_report', confirmedActive: 0, confirmedInactive: 0 };
  let confirmedActive = 0, confirmedInactive = 0;
  for (const audit of audits) {
    const team = canonicalTeam(audit.team);
    const inactiveNames = report.inactiveByTeam?.[team];
    if (!inactiveNames) continue;
    const playerName = normalizeName(audit.name);
    const roster = rosterRows.find(row => String(row.gsis_id) === String(audit.gsis_id) &&
      canonicalTeam(row.team) === team && Number(row.week) === Number(audit.week) &&
      Number(row.season) === 2026);
    // Require the same player ID, team, week, and displayed name on the source
    // roster before either an inactive-name match or an active-list complement.
    if (!audit.gsis_id || !roster || normalizeName(roster.full_name) !== playerName) continue;
    const isListedInactive = inactiveNames.includes(playerName);
    const rosterStatus = String(roster.status || '').toUpperCase();

    const evidence = {
      source: report.source, sourceUrl: report.url, sourceTitle: report.title,
      sourcePublishedAt: report.publishedAt, sourceFetchedAt: report.fetchedAt, sourceSha256: report.sourceSha256,
      reportWeek: report.week, complete: true, rosterStatus: rosterStatus || null,
      inactiveListsByTeam: report.inactiveDisplayNamesByTeam || report.inactiveByTeam,
      inactiveCounts: report.inactiveCounts,
    };
    if (isListedInactive) {
      audit.gameDayAvailability = { ...evidence, status: 'inactive', reason: 'player_named_on_complete_official_inactive_list' };
      audit.injury = { ...(audit.injury || {}), status: 'out', playable: false,
        label: 'official game-day inactive', source: 'nfl.com_game_day_inactives' };
      audit.hardOut = true;
      audit.availabilityHold = false;
      audit.reviewRequired = false;
      audit.status = 'ineligible_medical_status';
      audit.decision = 'exclude';
      confirmedInactive++;
      continue;
    }

    // Absence from the inactive list proves game-day active only when the
    // official report is complete for both teams and the player is on that
    // week's active roster. ACT alone is never treated as game-day active.
    if (rosterStatus === 'ACT' && audit.injury?.status !== 'out' && audit.gsis_id) {
      audit.gameDayAvailability = { ...evidence, status: 'active',
        reason: 'on_weekly_active_roster_and_absent_from_complete_official_inactive_list' };
      audit.injury = { ...(audit.injury || {}), status: 'available', playable: true,
        label: 'active — official inactive list checked', source: 'nfl.com_game_day_inactives' };
      audit.availabilityHold = false;
      audit.reviewRequired = (audit.flags || []).some(flag => flag.severity === 'block');
      audit.status = audit.reviewRequired ? 'needs_individual_verification' : 'verified_with_official_source';
      audit.decision = audit.reviewRequired ? 'hold_from_final_picks_until_verified'
        : 'eligible_for_candidate_generation_with_research_cautions';
      audit.externalSearchStatus = 'verified_by_official_game_day_inactives';
      confirmedActive++;
    }
  }
  return { applied: true, confirmedActive, confirmedInactive, unresolved: audits.filter(a => a.reviewRequired && !a.hardOut).length,
    source: report.url, fetchedAt: report.fetchedAt };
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
  const queryKey = actualQuery + ' poll-slot:' + pollSlot;
  const cached = G.state.searchLog.find(row => row.gameId === gameId && row.query === queryKey && row.accepted);
  const cachedReport = cached?.sources?.find(source => source.kind === 'official_game_day_inactives')?.report;
  if (cachedReport?.ok) return { searched: true, cached: true, ...applyOfficialInactiveReport({ audits, rosterRows, report: cachedReport }) };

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
        week, homeTeam, awayTeam, kickoffIso, fetchedAt, publishedAt: item.publishedAt });
      if (!report.ok) continue;
      G.recordSearch({ gameId, query: queryKey, gsisId: null, resultUrl: report.url,
        sources: [{ kind: 'official_game_day_inactives', report }], publishedAt: item.publishedAt,
        kickoffIso, accepted: true });
      return { searched: true, cached: false, ...applyOfficialInactiveReport({ audits, rosterRows, report }) };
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

module.exports = { normalizeName, canonicalTeam, parseOfficialInactiveReport, applyOfficialInactiveReport, resolveGameDayAvailability };
