'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const SourceRegistry = require('./source-registry');
const STATE_FILE = process.env.VERCEL ? '/tmp/gridiron-edge/gaps-state.json' : path.join(__dirname, 'gaps-state.json');
try { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); } catch (e) {}
let state = { searchLog: [], lastRuns: {}, budget: { used: 0, resetAt: null }, fetchedAt: {} };
try { state = Object.assign(state, JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))); } catch (e) {}
function saveState() { fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); }
function filter2026(rows, seasonField = 'season') { return rows.filter(r => Number(r[seasonField]) === 2026); }
function filterReg2026(rows) { return rows.filter(r => Number(r.season) === 2026 && (r.season_type === 'REG' || r.season_type === 'regular')); }
function resolveDepthChart(dcRows, { week, kickoffIso }) {
  const kickoff = new Date(kickoffIso).getTime(), wk = filter2026(dcRows).filter(r => Number(r.week) === week);
  const before = wk.filter(r => { const t = r.dt ? new Date(r.dt).getTime() : 0; return t > 0 && t < kickoff; });
  const latest = new Map();
  for (const r of before) { const key = `${r.gsis_id}|${r.position}`, t = new Date(r.dt).getTime(), prev = latest.get(key); if (!prev || t > prev._t) latest.set(key, Object.assign({ _t: t }, r)); }
  const snapshotDt = before.length ? new Date(Math.max(...before.map(r => new Date(r.dt).getTime()))).toISOString() : null;
  return { rows: Array.from(latest.values()).map(({ _t, ...r }) => r), snapshotDt, stale: !snapshotDt, reason: snapshotDt ? 'pre-kickoff snapshot used' : 'no pre-kickoff snapshot' };
}
function parseTimestampUtc(value) {
  const raw = String(value || '').trim();
  if (!raw) return NaN;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw)) return Date.parse(raw);
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  return Date.parse(normalized + 'Z');
}

function reconcileInjury({ injuriesRows, rosterRows, gsisId, week, kickoffIso }) {
  const kickoff = kickoffIso ? new Date(kickoffIso).getTime() : NaN;
  // nflverse's 2025+ injury export no longer contains per-row date_modified.
  // Its maintainers confirm injury reports are week-scoped and always submitted
  // before that week's game kickoff. Use only the target season/week row; never
  // invent a timestamp. If a timestamp is supplied, still enforce it strictly.
  const matching = Number.isFinite(kickoff) ? (injuriesRows || []).filter(row => {
    if (String(row.gsis_id) !== String(gsisId) || Number(row.week) !== Number(week) ||
        Number(row.season) !== 2026) return false;
    if (row.date_modified == null || String(row.date_modified).trim() === '') return true;
    const modified = parseTimestampUtc(row.date_modified);
    return Number.isFinite(modified) && modified < kickoff;
  }).sort((a, b) => {
    const at = parseTimestampUtc(a.date_modified), bt = parseTimestampUtc(b.date_modified);
    return (Number.isFinite(bt) ? bt : -Infinity) - (Number.isFinite(at) ? at : -Infinity);
  }) : [];
  const inj = matching[0] || null;
  const report = inj?.report_status ? String(inj.report_status).trim() : null;
  const normalize = value => String(value || '').toLowerCase().replace(/[ _-]+/g, ' ').trim();
  const r = normalize(report);
  const outStatuses = new Set(['out', 'ir', 'injured reserve', 'pup', 'suspended', 'doubtful', 'inactive']);
  const availableStatuses = new Set(['available', 'active', 'probable']);
  const noGameDesignation = Boolean(inj) && !report;
  const status = outStatuses.has(r) ? 'out' : (r === 'questionable' ? 'questionable' : (availableStatuses.has(r) || noGameDesignation ? 'available' : 'unknown'));
  const label = status === 'out' ? (r === 'doubtful' ? 'doubtful' : 'out')
    : status === 'questionable' ? 'questionable' : status === 'available' ? (noGameDesignation ? 'no game designation on official report' : 'available designation') : 'status unknown';
  // Weekly-roster status is not a game-day inactive list. It is retained only
  // as context and never promotes a player to active or clears a medical hold.
  const ros = (rosterRows || []).find(row => String(row.gsis_id) === String(gsisId) &&
    Number(row.week) === Number(week) && Number(row.season) === 2026) || null;
  return { playable: status === 'out' ? false : status === 'available' ? true : null, status, label, report,
    game: null, rosterStatus: ros?.status || null, source: inj ? 'injuries' : 'none',
    injuryRecordFound: Boolean(inj), rosterRecordFound: Boolean(ros),
    dateModified: inj?.date_modified || null,
    timingEvidence: inj ? (inj.date_modified ? 'row_timestamp_before_target_kickoff' : 'target_week_nfl_injury_report_pre_kickoff_policy') : null };
}
function detectNextWeek(scoreboardJson) {
  const weeks = new Map();
  for (const ev of (scoreboardJson.events || [])) {
    const wk = Number(ev.week && ev.week.number); if (!wk) continue;
    const st = ev.competitions && ev.competitions[0] && ev.competitions[0].status && ev.competitions[0].status.type && ev.competitions[0].status.type.state;
    const cur = weeks.get(wk) || { pre: 0, in: 0, post: 0 };
    if (st === 'pre') cur.pre++; else if (st === 'in') cur.in++; else if (st === 'post') cur.post++; weeks.set(wk, cur);
  }
  const sorted = Array.from(weeks.entries()).sort((a, b) => a[0] - b[0]), next = sorted.find(([, v]) => v.pre > 0 || v.in > 0);
  if (next) return { week: next[0], state: 'live or upcoming' };
  const last = sorted[sorted.length - 1]; return { week: last ? last[0] : null, state: last ? 'all finished' : 'no data' };
}
function kickoffFromEvent(ev) { const iso = (ev.competitions && ev.competitions[0] && ev.competitions[0].date) || ev.date; return iso ? new Date(iso).toISOString() : null; }
// Allows up to 12 bounded player-status searches plus six 15-minute official inactive-list polls per game.
const SEARCH_BUDGET = { monthly: 1000, perGame: 18 };
function monthKey(d = new Date()) { return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; }
function normalizeQuery(q) { return q.toLowerCase().replace(/\s+/g, ' ').trim(); }
function searchHash(q) { return crypto.createHash('sha256').update(normalizeQuery(q)).digest('hex').slice(0, 16); }
function canSearch({ gameId, query }) {
  const h = searchHash(query);
  if (state.searchLog.some(s => s.hash === h)) return { ok: false, reason: 'duplicate query' };
  if (state.searchLog.filter(s => s.gameId === gameId).length >= SEARCH_BUDGET.perGame) return { ok: false, reason: `per-game cap (${SEARCH_BUDGET.perGame})` };
  const mk = monthKey(); if (state.budget.resetAt !== mk) { state.budget = { used: 0, resetAt: mk }; saveState(); }
  if (state.budget.used >= SEARCH_BUDGET.monthly) return { ok: false, reason: 'monthly cap' };
  return { ok: true };
}
function recordSearch({ gameId, gsisId, query, resultUrl, sources, publishedAt, discoveryProvider, discoveryQuery, discoveredAt, discoveryPublishedAt, kickoffIso, accepted, rejectReason }) {
  const h = searchHash(query); let acceptedBool = accepted, reason = rejectReason || null;
  if (acceptedBool === undefined) {
    const pub = publishedAt ? new Date(publishedAt) : null, k = kickoffIso ? new Date(kickoffIso) : null;
    const in2026 = pub && pub.getUTCFullYear() === 2026, beforeKick = !k || (pub && pub < k);
    acceptedBool = Boolean(in2026 && beforeKick); if (!acceptedBool) reason = !in2026 ? 'not 2026' : 'after kickoff';
  }
  state.searchLog.push({ ts: new Date().toISOString(), gameId, gsisId: gsisId || null, query, hash: h, resultUrl: resultUrl || null, sources: sources || [], publishedAt: publishedAt || null, discoveryProvider: discoveryProvider || null, discoveryQuery: discoveryQuery || null, discoveredAt: discoveredAt || null, discoveryPublishedAt: discoveryPublishedAt || null, kickoffIso: kickoffIso || null, accepted: acceptedBool, rejectReason: reason });
  if (acceptedBool) state.budget.used++; saveState(); return { accepted: acceptedBool, reason };
}
const STALE_HOURS = { stats_player: 24, stats_team: 24, pbp: 24, snap_counts: 24, injuries: 1, weekly_rosters: 12, depth_charts: 12, schedules: 24, ftn_charting: 24, pfr_advstats: 24, players: 168 };
function markFetched(file, fetchedAt = null) {
  if (!fetchedAt || !Number.isFinite(new Date(fetchedAt).getTime())) throw new Error(`Cannot mark ${file} fetched without a valid retrieval timestamp.`);
  state.fetchedAt[file] = new Date(fetchedAt).toISOString(); saveState();
}
function isSourcePregameEligible(sourceRecord, { category, kickoffIso, targetTeamCode } = {}) {
  if (!sourceRecord || typeof sourceRecord !== 'object') return false;
  const normalized = SourceRegistry.normalizeEvidenceRecord({
    ...sourceRecord,
    category: category || sourceRecord.category,
  }, { kickoffIso, targetTeamCode });
  return normalized.pregameEligible === true;
}
function modelSourceCutoff(sourceManifest, kickoffIso) {
  const required = [
    'stats_player', 'pbp', 'snap_counts', 'schedules',
    'weekly_rosters', 'depth_charts', 'injuries', 'players',
  ];
  const optional = ['ftn_charting'];
  const normalized = SourceRegistry.normalizeSourceManifest(sourceManifest, { kickoffIso });
  const postKickoffOrUnverifiedSources = required.filter(name =>
    normalized.sources?.[name]?.pregameEligible !== true);
  const ineligibleRoleSources = required.filter(name =>
    !['primary', 'fallback'].includes(normalized.sources?.[name]?.sourceRole));
  const excludedSources = required.filter(name =>
    normalized.sources?.[name]?.trustStatus === 'excluded');
  const kickoffMs = SourceRegistry.parseIsoTimestamp(kickoffIso);
  const staleSources = required.filter(name => {
    const retrievedAt = normalized.sources?.[name]?.retrievedAt ||
      normalized.sources?.[name]?.fetchedAt || null;
    const retrievedMs = SourceRegistry.parseIsoTimestamp(retrievedAt);
    const maxAgeMs = (STALE_HOURS[name] || 24) * 3600000;
    return !Number.isFinite(kickoffMs) || !Number.isFinite(retrievedMs) ||
      retrievedMs > kickoffMs || kickoffMs - retrievedMs > maxAgeMs;
  });
  const optionalUntrustedSources = optional.filter(name =>
    normalized.sources?.[name] && normalized.sources[name].pregameEligible !== true);
  return {
    sourceAsOfKickoff: Boolean(normalized.ok === true &&
      postKickoffOrUnverifiedSources.length === 0 && ineligibleRoleSources.length === 0 &&
      staleSources.length === 0),
    postKickoffOrUnverifiedSources,
    ineligibleRoleSources,
    excludedSources,
    staleSources,
    optionalUntrustedSources,
  };
}
function validateRefreshEvidence(result, { kickoffIso, targetWeek, now = Date.now() } = {}) {
  if (!result || result.ok !== true || result.validated !== true) throw new Error('Pregame source refresh was not completed and validated.');
  if (!result.source || !result.url) throw new Error('Injury refresh evidence is missing its source identity.');
  if (!Number.isFinite(Number(result.rows)) || Number(result.rows) <= 0) throw new Error('Injury refresh contains no validated rows.');
  const kickoff = SourceRegistry.parseIsoTimestamp(kickoffIso);
  if (!Number.isFinite(kickoff)) throw new Error('Target game kickoff is missing or invalid.');
  if (!Number.isInteger(Number(targetWeek)) || Number(result.targetWeek) !== Number(targetWeek)) throw new Error('Refresh evidence does not identify the target game week.');
  if (!result.rosterSource || !result.rosterUrl) throw new Error('Weekly-roster refresh evidence is missing its source identity.');
  if (!Number.isFinite(Number(result.rosterRows)) || Number(result.rosterRows) <= 0) throw new Error('No weekly roster rows cover the target game week.');
  const validateRefreshSourceRole = (label, category, sourceId, sourceUrl, fallbackReason, unavailablePrimarySourceId) => {
    if (!SourceRegistry.isTrustedSource(category, sourceId, sourceUrl)) {
      throw new Error(label + ' refresh uses an untrusted or excluded source.');
    }
    const policy = SourceRegistry.getSourcePolicy(category);
    // This refresh represents a bulk, two-team feed and has no single targetTeamCode.
    // Team-site evidence is therefore not an applicable primary here; it cannot be
    // claimed unavailable to unlock an ESPN fallback while NFL.com remains available.
    const applicablePrimarySources = policy.primarySources.filter(primarySourceId =>
      primarySourceId !== 'team_official');
    if (applicablePrimarySources.includes(sourceId)) {
      return { sourceRole: 'primary', fallbackReason: null, unavailablePrimarySourceId: null };
    }
    const primaryId = String(unavailablePrimarySourceId || '').trim();
    const reason = String(fallbackReason || '').trim();
    if (policy.fallbackSources.includes(sourceId) && reason &&
        applicablePrimarySources.length > 0 && applicablePrimarySources.includes(primaryId)) {
      return { sourceRole: 'fallback', fallbackReason: reason, unavailablePrimarySourceId: primaryId };
    }
    throw new Error(label + ' refresh source is not primary and has no explicit approved fallback reason.');
  };
  const injurySourceId = SourceRegistry.inferSourceIdFromUrl(result.url);
  const injurySourceRole = validateRefreshSourceRole(
    'Injury', 'availability', injurySourceId, result.url,
    result.injuryFallbackReason, result.injuryUnavailablePrimarySourceId,
  );
  const rosterSourceId = SourceRegistry.inferSourceIdFromUrl(result.rosterUrl);
  const rosterSourceRole = validateRefreshSourceRole(
    'Weekly roster', 'player_identity', rosterSourceId, result.rosterUrl,
    result.rosterFallbackReason, result.rosterUnavailablePrimarySourceId,
  );
  const injuryContentSha256 = result.sourceContentSha256 || result.contentSha256 || null;
  const rosterContentSha256 = result.rosterContentSha256 || result.rosterSha256 || null;
  if (result.contentFetched !== true || !SourceRegistry.validHash(injuryContentSha256)) {
    throw new Error('Injury refresh has no verified original-source content artifact.');
  }
  if (result.rosterContentFetched !== true || !SourceRegistry.validHash(rosterContentSha256)) {
    throw new Error('Weekly roster refresh has no verified original-source content artifact.');
  }
  const teams = (result.targetTeams || []).map(team => String(team || '').toUpperCase()).filter(Boolean);
  if (teams.length !== 2 || new Set(teams).size !== 2) throw new Error('Refresh evidence does not identify both target-game teams.');
  for (const team of teams) {
    if (!Number.isFinite(Number(result.teamCoverage?.[team])) || Number(result.teamCoverage[team]) <= 0) {
      throw new Error(`Weekly-roster source has no target-week rows for ${team}.`);
    }
  }
  const checkSource = (label, sourceTimestamp, fetchedAt, maxAgeHours) => {
    const sourceTime = SourceRegistry.parseIsoTimestamp(sourceTimestamp);
    const fetched = SourceRegistry.parseIsoTimestamp(fetchedAt);
    if (!Number.isFinite(sourceTime)) throw new Error(`${label} source has no valid publication/feed timestamp.`);
    if (!Number.isFinite(fetched)) throw new Error(`${label} source has no valid retrieval timestamp.`);
    if (fetched > now + 60000) throw new Error(`${label} source retrieval timestamp is in the future.`);
    if (sourceTime > fetched) throw new Error(`${label} source publication timestamp is after retrieval.`);
    if ((now - fetched) > maxAgeHours * 3600000) throw new Error(`${label} source is stale (older than ${maxAgeHours} hours).`);
    if (sourceTime >= kickoff || fetched >= kickoff) {
      throw new Error(`${label} source timestamp or retrieval is at or after kickoff; it cannot support a pregame decision.`);
    }
    return {
      sourceTimestamp: new Date(sourceTime).toISOString(),
      fetchedAt: new Date(fetched).toISOString(),
      ageHours: +((now - fetched) / 3600000).toFixed(2),
    };
  };
  const injuryFreshness = checkSource('Injury', result.sourceTimestamp, result.fetchedAt, STALE_HOURS.injuries);
  const rosterFreshness = checkSource('Weekly roster', result.rosterSourceTimestamp, result.rosterFetchedAt, STALE_HOURS.weekly_rosters);
  return {
    ok: true,
    source: result.source,
    sourceId: injurySourceId,
    sourceRole: injurySourceRole.sourceRole,
    fallbackReason: injurySourceRole.fallbackReason,
    unavailablePrimarySourceId: injurySourceRole.unavailablePrimarySourceId,
    url: result.url,
    sourceTimestamp: injuryFreshness.sourceTimestamp,
    fetchedAt: injuryFreshness.fetchedAt,
    contentFetched: true,
    sourceContentSha256: injuryContentSha256,
    rows: Number(result.rows),
    ageHours: injuryFreshness.ageHours,
    targetWeek: Number(targetWeek),
    rosterSource: result.rosterSource || null,
    rosterSourceId,
    rosterSourceRole: rosterSourceRole.sourceRole,
    rosterFallbackReason: rosterSourceRole.fallbackReason,
    rosterUnavailablePrimarySourceId: rosterSourceRole.unavailablePrimarySourceId,
    rosterUrl: result.rosterUrl,
    rosterSourceTimestamp: rosterFreshness.sourceTimestamp,
    rosterFetchedAt: rosterFreshness.fetchedAt,
    rosterContentFetched: true,
    rosterContentSha256,
    rosterRows: Number(result.rosterRows),
    rosterAgeHours: rosterFreshness.ageHours,
  };
}
function freshness(file) {
  const t = state.fetchedAt[file]; if (!t) return { file, fetchedAt: null, stale: true, reason: 'never fetched' };
  const hrs = (Date.now() - new Date(t).getTime()) / 36e5, limit = STALE_HOURS[file] || 24;
  return { file, fetchedAt: t, ageHours: +hrs.toFixed(1), stale: hrs > limit, limit };
}

function summarizeAvailabilityAudits(audits = []) {
  const summary = {
    total: audits.length,
    byStatus: {},
    unknownReasons: {
      no_injury_record: 0,
      injury_record_unrecognized_status: 0,
      missing_identity: 0,
      other: 0,
    },
    byInjuryRecord: { found: 0, missing: 0 },
    byRosterRecord: { found: 0, missing: 0 },
    byTeam: {},
    byPosition: {},
    unknownPlayers: [],
  };
  const increment = (map, key) => { const k = String(key || 'unknown'); map[k] = (map[k] || 0) + 1; };
  for (const audit of audits) {
    const injury = audit.injury || {};
    const status = String(injury.status || 'unknown');
    increment(summary.byStatus, status);
    summary.byInjuryRecord[injury.injuryRecordFound ? 'found' : 'missing']++;
    summary.byRosterRecord[injury.rosterRecordFound ? 'found' : 'missing']++;
    increment(summary.byTeam, audit.team);
    increment(summary.byPosition, audit.position);
    if (status === 'unknown') {
      let reason = 'other';
      if (!audit.gsis_id) reason = 'missing_identity';
      else if (!injury.injuryRecordFound) reason = 'no_injury_record';
      else if (injury.injuryRecordFound) reason = 'injury_record_unrecognized_status';
      summary.unknownReasons[reason]++;
      summary.unknownPlayers.push({
        gsis_id: audit.gsis_id || null, name: audit.name || null,
        team: audit.team || null, position: audit.position || null,
        reportStatus: injury.report || null,
        injuryRecordFound: Boolean(injury.injuryRecordFound),
        rosterRecordFound: Boolean(injury.rosterRecordFound),
        rosterStatus: injury.rosterStatus || null,
        reason,
      });
    }
  }
  summary.unknownPlayers.sort((a, b) => String(a.team).localeCompare(String(b.team)) ||
    String(a.position).localeCompare(String(b.position)) || String(a.name).localeCompare(String(b.name)));
  return summary;
}

function eligible({ injury, team, week }) {
  // Sample size, snap share and depth rank are audit signals, not automatic
  // exclusions. Player-audit.js decides whether individual verification is
  // required before a candidate can reach the final pick list.
  if (injury.status !== 'available' || injury.playable !== true) return { ok: false, reason: injury.label || 'status unknown' };
  if (week >= 17 && team) { const risk = require('./tune').restingRisk(team, week); if (risk) return { ok: false, reason: `resting: ${risk.reason}` }; }
  return { ok: true, reason: 'eligible_pending_player_audit' };
}
const KICKOFF_REFRESH_LEAD_MS = 60 * 60 * 1000;
function kickoffRefreshAt(kickoffIso) {
  const kickoff = new Date(kickoffIso).getTime();
  if (!Number.isFinite(kickoff)) throw new Error('Cannot schedule game-day refresh without a valid kickoff timestamp.');
  return kickoff - KICKOFF_REFRESH_LEAD_MS;
}
function shouldRunKickoffRefresh(kickoffIso, now = Date.now()) {
  const kickoff = new Date(kickoffIso).getTime();
  return Number.isFinite(kickoff) && kickoff > now && kickoff - now <= KICKOFF_REFRESH_LEAD_MS;
}
function scheduleKickoffJobs(games) {
  const timers = [];
  for (const g of games) {
    const fireAt = kickoffRefreshAt(g.kickoffIso), delay = fireAt - Date.now(), key = `prekick:${g.id}`;
    if (delay <= 0) { state.lastRuns[key] = { at: new Date().toISOString(), note: 'window passed; catch-up on open' }; saveState(); continue; }
    const t = setTimeout(async () => { try { await g.run(); state.lastRuns[key] = { at: new Date().toISOString(), ok: true }; } catch (e) { state.lastRuns[key] = { at: new Date().toISOString(), ok: false, error: String(e) }; } saveState(); }, delay);
    timers.push(t);
  }
  return { cancel: () => timers.forEach(clearTimeout), scheduled: timers.length };
}
function armDaily(fn) {
  function msUntil8amET() {
    const now = new Date(), et = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' })), target = new Date(et);
    target.setHours(8, 0, 0, 0); if (target <= et) target.setDate(target.getDate() + 1); return target.getTime() - et.getTime();
  }
  function arm() { setTimeout(async () => { try { await fn(); state.lastRuns.daily = { at: new Date().toISOString(), ok: true }; } catch (e) { state.lastRuns.daily = { at: new Date().toISOString(), ok: false, error: String(e) }; } saveState(); arm(); }, msUntil8amET()); }
  arm();
}
function buildPlayerIndex(playersRows) {
  const idx = new Map();
  for (const p of playersRows) if (p.gsis_id) idx.set(p.gsis_id, { gsis_id: p.gsis_id, espn_id: p.espn_id || null, pfr_id: p.pfr_id || null, display_name: p.display_name || p.short_name || null, position: p.position || null, team: p.latest_team || null });
  return idx;
}
module.exports = { filter2026, filterReg2026, resolveDepthChart, parseTimestampUtc, reconcileInjury, detectNextWeek, kickoffFromEvent, canSearch, recordSearch, SEARCH_BUDGET, markFetched, freshness, STALE_HOURS, validateRefreshEvidence, modelSourceCutoff, isSourcePregameEligible, eligible, KICKOFF_REFRESH_LEAD_MS, kickoffRefreshAt, shouldRunKickoffRefresh, scheduleKickoffJobs, armDaily, buildPlayerIndex, summarizeAvailabilityAudits, state, saveState };
