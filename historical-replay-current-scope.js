'use strict';

// Retrospective reconstruction only. This report is deliberately separate from
// automation.js and walk-forward.js: it never creates or mutates frozen picks.
const fs = require('fs');
const path = require('path');
const N = require('./normalize');
const S = require('./study');
const G = require('./gaps');
const P = require('./picks');
const WF = require('./walk-forward');
const PlayerAudit = require('./player-audit');
const { isExcludedPlayer, isAllowedActiveResearchPropForPosition } = require('./prop-catalog');
const { buildPregameBettingUniverse } = require('./betting-universe');
const { DEFAULT_WEIGHTS } = require('./tuning');
const { buildMarketValueSourceAudit } = require('./market-source-audit');
const { normalizeNoPlayStatus } = require('./no-play-evidence');
const { wilsonLowerBound, rankCandidates } = require('./candidate-ranking');

const DATA = path.join(__dirname, 'data');
const OUT = path.join(__dirname, 'historical-replay');
const FIRST_WEEK = 1;
const LAST_WEEK = 14;
const HOLDOUT_START_WEEK = 11;
const HOLDOUT_END_WEEK = 14;

function read(name) {
  return JSON.parse(fs.readFileSync(path.join(DATA, name + '.json'), 'utf8'));
}
function groupByGame(rows) {
  const out = {};
  for (const row of rows || []) {
    if (!row.game_id) continue;
    (out[String(row.game_id)] ||= []).push(row);
  }
  return out;
}

function indexByPlayer(rows) {
  const out = new Map();
  for (const row of rows || []) {
    const id = String(row.gsis_id || row.player_id || '');
    if (!id) continue;
    if (!out.has(id)) out.set(id, []);
    out.get(id).push(row);
  }
  return out;
}
function indexByPlayerWeek(rows) {
  const out = new Map();
  for (const row of rows || []) {
    const id = String(row.gsis_id || '');
    if (!id) continue;
    const key = `${id}|${Number(row.week)}|${Number(row.season)}`;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(row);
  }
  return out;
}
const SNAP_PLAYER_INDEX_CACHE = new WeakMap();
function snapsByPlayerIndex(snapsByGame) {
  if (snapsByGame && SNAP_PLAYER_INDEX_CACHE.has(snapsByGame)) return SNAP_PLAYER_INDEX_CACHE.get(snapsByGame);
  const index = indexByPlayer(Object.values(snapsByGame || {}).flat());
  if (snapsByGame && typeof snapsByGame === 'object') SNAP_PLAYER_INDEX_CACHE.set(snapsByGame, index);
  return index;
}
function completed(game) {
  return game?.home_score != null && game.home_score !== '' &&
    game?.away_score != null && game.away_score !== '';
}
function knownNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}
function seasonMajority(candidate) {
  const over = candidate.evidence?.over?.season?.rate;
  const under = candidate.evidence?.under?.season?.rate;
  if (!knownNumber(over) || !knownNumber(under) || Number(over) === Number(under)) return null;
  return Number(over) > Number(under) ? 'over' : 'under';
}

function actualValueForProp({ prop, playerId, statRow, pbpRows = [] }) {
  const stats = statRow?.stats || {};
  if (!['longest_reception','longest_rush','longest_pass'].includes(prop)) {
    const value = stats[prop];
    return knownNumber(value) ? Number(value) : null;
  }
  if (prop === 'longest_rush' && !(pbpRows || []).some(play =>
    play?.game_id != null && String(play.game_id) === String(statRow?.game_id))) return null;
  let expected, observed = 0, knownYards = 0, longest = null, unknownNoPlayStatus = false;
  for (const play of pbpRows || []) {
    if (!play || play.game_id !== statRow?.game_id) continue;
    let matches = false, yards = null;
    if (prop === 'longest_reception') {
      matches = Number(play.complete_pass) === 1 &&
        String(play.receiver_player_id || play.receiver_id || '') === String(playerId);
      yards = play.receiving_yards;
    } else if (prop === 'longest_pass') {
      matches = Number(play.complete_pass) === 1 &&
        String(play.passer_player_id || '') === String(playerId);
      yards = play.yards_gained;
    } else {
      const isKneel = Number(play.qb_kneel) === 1 || play.play_type === 'qb_kneel';
      const runner = play.runner_player_id || play.rusher_player_id || (isKneel ? play.passer_player_id : null);
      const hasRushAttemptFlag = play.rush_attempt != null && play.rush_attempt !== '';
      const isTwoPointAttempt = Number(play.two_point_attempt) === 1;
      const isRushAttempt = isKneel || (!isTwoPointAttempt && (hasRushAttemptFlag
        ? Number(play.rush_attempt) === 1
        : play.play_type === 'run'));
      const noPlayStatus = normalizeNoPlayStatus(play.no_play);
      if (noPlayStatus === 1 || play.play_type === 'no_play') continue;
      matches = String(runner || '') === String(playerId) && isRushAttempt;
      if (matches && noPlayStatus == null) unknownNoPlayStatus = true;
      yards = play.yards_gained;
    }
    if (!matches) continue;
    observed++;
    if (!knownNumber(yards)) continue;
    knownYards++;
    longest = longest == null ? Number(yards) : Math.max(longest, Number(yards));
  }
  if (prop === 'longest_reception') expected = stats.receptions;
  else if (prop === 'longest_pass') expected = stats.completions;
  else expected = stats.rush_attempts;
  if (!knownNumber(expected)) return null;
  if (prop === 'longest_rush' && unknownNoPlayStatus) return null;
  expected = Number(expected);
  if (expected === 0 && observed === 0) return 0;
  if (expected > 0 && observed === expected && knownYards === expected && longest != null) return longest;
  return null;
}

function gradeCandidate(candidate, actual) {
  const threshold = candidate.usualNumber;
  const last5Side = WF.majoritySide(candidate.last5, threshold);
  const seasonSide = seasonMajority(candidate);
  return {
    model_recommended: WF.gradeSide(actual, threshold,
      candidate.recommendedSide === 'yes' ? 'over' : candidate.recommendedSide),
    always_over: WF.gradeSide(actual, threshold, 'over'),
    always_under: WF.gradeSide(actual, threshold, 'under'),
    last5_majority: WF.gradeSide(actual, threshold, last5Side),
    season_majority: WF.gradeSide(actual, threshold, seasonSide),
  };
}
function summarize(rows, method, scope = 'all_candidates') {
  const selected = scope === 'top_ranked' ? rows.filter(row => row.candidateRank === 1)
    : scope === 'legacy_top_ranked' ? rows.filter(row => row.legacyGlobalRank === 1) : rows;
  const outcomes = selected.map(row => row.outcomes[method]);
  const hits = outcomes.filter(x => x.status === 'hit').length;
  const misses = outcomes.filter(x => x.status === 'miss').length;
  const pushes = outcomes.filter(x => x.status === 'push').length;
  const missingActual = outcomes.filter(x => x.status === 'missing_actual').length;
  const invalid = outcomes.filter(x => x.status === 'no_valid_side_or_threshold').length;
  const graded = hits + misses;
  return { method, scope, candidates: selected.length, graded, hits, misses, pushes,
    missingActual, invalid, hitRate: graded ? hits / graded : null,
    wilsonLower95: wilsonLowerBound(hits, graded) };
}
function aggregate(records) {
  const methods = ['model_recommended','always_over','always_under','last5_majority','season_majority'];
  const result = {};
  for (const method of methods) result[method] = {
    allCandidates: summarize(records, method),
    topRanked: summarize(records, method, 'top_ranked'),
  };
  return result;
}

function matchedMethodComparison(records, primaryMethod, baselineMethod) {
  const selected = (records || []).filter(row => row.candidateRank === 1);
  const statusFor = (row, method) => row.outcomes?.[method]?.status || 'missing_outcome';
  const isGraded = status => status === 'hit' || status === 'miss';
  const matched = selected.filter(row =>
    isGraded(statusFor(row, primaryMethod)) && isGraded(statusFor(row, baselineMethod)));
  const summarizeMatched = method => {
    const hits = matched.filter(row => statusFor(row, method) === 'hit').length;
    const misses = matched.length - hits;
    return { hits, misses, graded: matched.length, hitRate: matched.length ? hits / matched.length : null };
  };
  const statusCounts = method => Object.fromEntries(
    [...new Set(selected.map(row => statusFor(row, method)))].sort()
      .map(status => [status, selected.filter(row => statusFor(row, method) === status).length]));
  const primary = summarizeMatched(primaryMethod);
  const baseline = summarizeMatched(baselineMethod);
  return {
    candidateRecords: selected.length,
    matchedRecords: matched.length,
    excludedRecords: selected.length - matched.length,
    primaryMethod,
    baselineMethod,
    primary,
    baseline,
    hitRateDifference: primary.hitRate == null || baseline.hitRate == null
      ? null : primary.hitRate - baseline.hitRate,
    statusCounts: {
      primary: statusCounts(primaryMethod),
      baseline: statusCounts(baselineMethod),
    },
  };
}
function matchedTopRankedComparisons(records) {
  return Object.fromEntries(['last5_majority', 'season_majority', 'always_over', 'always_under']
    .map(method => [method, matchedMethodComparison(records, 'model_recommended', method)]));
}
function groupedSummaries(records, keyFn) {
  const groups = new Map();
  for (const row of records) {
    const key = keyFn(row);
    if (key == null || key === '') continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return Object.fromEntries([...groups.entries()].sort(([a],[b]) => String(a).localeCompare(String(b)))
    .map(([key, rows]) => [key, {
      allCandidates: summarize(rows, 'model_recommended'),
      topRanked: summarize(rows, 'model_recommended', 'top_ranked'),
    }]));
}
function historicalScheduleForTarget(targetGame, scheduleByGame) {
  const targetWeek = Number(targetGame?.week);
  return Object.fromEntries(Object.entries(scheduleByGame || {}).filter(([gameId, game]) =>
    String(gameId) === String(targetGame?.game_id) || Number(game?.week) < targetWeek));
}

function assertCutoff(game, target, scheduleByGame, cutoff) {
  const kickoff = Date.parse(target.kickoff_iso || '');
  if (!Number.isFinite(kickoff) || String(cutoff?.targetGameId) !== String(target.game_id) ||
      Date.parse(cutoff?.targetKickoffIso || '') !== kickoff ||
      !Array.isArray(cutoff?.eligibleGameIds)) {
    throw new Error(`Invalid target-specific historical cutoff for ${target.game_id}`);
  }
  for (const id of cutoff.eligibleGameIds) {
    const prior = scheduleByGame[id];
    const priorWeek = Number(prior?.week);
    const targetWeek = Number(target.week);
    const cutoffWeek = Number(cutoff.cutoffWeek);
    if (!prior || String(id) === String(target.game_id) ||
        !Number.isFinite(priorWeek) || priorWeek >= targetWeek ||
        (Number.isFinite(cutoffWeek) && priorWeek > cutoffWeek) ||
        !Number.isFinite(Date.parse(prior.kickoff_iso || '')) ||
        Date.parse(prior.kickoff_iso) >= kickoff || !completed(prior) ||
        String(prior.season_type || prior.game_type || 'REG').toUpperCase() !== 'REG') {
      throw new Error(`Historical cutoff contains an ineligible game: target=${target.game_id}, prior=${id}`);
    }
  }
  return { eligibleGameCount: cutoff.eligibleGameIds.length, cutoffWeek: cutoff.cutoffWeek ?? null,
    holdoutApplied: Boolean(cutoff.holdoutApplied),
    sameWeekGamesExcludedForNoVerifiedFinalTime: cutoff.sameWeekGamesExcludedForNoVerifiedFinalTime || [] };
}

function initializeHistoricalState() {
  const { STATE, targetContextForGame } = require('./server');
  const manifest = read('manifest');
  if (manifest.ok !== true || Number(manifest.season) !== 2026) {
    throw new Error('Historical replay requires a validated 2026 source manifest.');
  }
  const required = ['stats_player','pbp','snap_counts','schedules','weekly_rosters','depth_charts','injuries','ftn_charting','players'];
  for (const name of required) if (!manifest.sources?.[name]) throw new Error(`Manifest missing source ${name}`);

  const raw = Object.fromEntries(required.map(name => [name, read(name)]));
  const stats = N.normalizeStats(raw.stats_player).filter(r => String(r.season_type || 'REG').toUpperCase() === 'REG');
  const pbp = N.normalizePbp(raw.pbp).filter(r => String(r.season_type || 'REG').toUpperCase() === 'REG');
  const snaps = N.normalizeSnaps(raw.snap_counts, raw.players);
  const schedules = N.normalizeSchedules(raw.schedules).filter(g =>
    String(g.season_type || g.game_type || 'REG').toUpperCase() === 'REG');
  const scheduleByGame = Object.fromEntries(schedules.map(g => [String(g.game_id), g]));
  const snapsByGame = groupByGame(snaps);
  const statsByGame = groupByGame(stats);
  const pbpByGame = groupByGame(pbp);
  const ftnByGame = groupByGame(raw.ftn_charting);

  // Normalize each week's roster against only that week's depth-chart snapshot
  // available before the target kickoff. Do not use a current-week roster view.
  const weeklyRosterByGame = N.normalizeRostersForGames({
    rosters: raw.weekly_rosters, depthCharts: raw.depth_charts, schedules,
  });
  const rosterHistoryByKey = new Map();
  for (const game of schedules) {
    const rows = (weeklyRosterByGame[game.game_id] || []).filter(r =>
      String(r.team || '').toUpperCase() === String(game.home_team || '').toUpperCase() ||
      String(r.team || '').toUpperCase() === String(game.away_team || '').toUpperCase());
    weeklyRosterByGame[game.game_id] = rows;
    for (const row of rows) {
      const key = String(row.gsis_id) + '|' + String(row.week) + '|' + String(row.team || '').toUpperCase();
      if (!rosterHistoryByKey.has(key)) rosterHistoryByKey.set(key, row);
    }
  }
  const rosterHistory = [...rosterHistoryByKey.values()];
  const rosterHistoryByPlayer = indexByPlayer(rosterHistory);
  const rosterIndex = indexByPlayerWeek(rosterHistory);
  const injuryIndex = indexByPlayerWeek(raw.injuries);

  STATE.CURRENT_WEEK = LAST_WEEK + 1;
  STATE.SCHEDULE_BY_GAME = scheduleByGame;
  STATE.STATS = stats;
  STATE.PBP = pbp;
  STATE.SNAPS = snaps;
  STATE.INJURIES = raw.injuries;
  STATE.ROSTERS = rosterHistory;
  STATE.PLAYERS_INDEX = G.buildPlayerIndex(raw.players);
  STATE.PLAYERS_BY_GSIS = Object.fromEntries(raw.players.filter(p => p.gsis_id).map(p => [String(p.gsis_id), p]));
  STATE.PBP_BY_GAME = pbpByGame;
  STATE.FTN_BY_GAME = ftnByGame;
  STATE.SNAPS_BY_GAME = snapsByGame;
  STATE.WEEKLY_ROSTER_BY_GAME = weeklyRosterByGame;
  STATE.PICKS_BY_GAME = {};
  STATE.PROPS_BY_GAME = {};
  STATE.PLAYER_AUDITS_BY_GAME = {};
  STATE.PLAYERS_POS = {};
  for (const row of rosterHistory) if (row.gsis_id && row.position) STATE.PLAYERS_POS[String(row.gsis_id)] = row.position;
  STATE.STUDY = S.buildStudy({ stats, snapsByGame, scheduleByGame, currentWeek: LAST_WEEK + 1,
    cutoffWeek: LAST_WEEK, pbp, playersPos: STATE.PLAYERS_POS });
  STATE.PROP_TRUST = STATE.STUDY.propTrust || {};

  // Targets sharing the same week and eligible-game set have identical
  // historical study inputs. Reuse that expensive study while refreshing
  // target-specific cutoff metadata for every game.
  const targetContextCache = new Map();
  function cachedTargetContextForGame(gameId) {
    const targetGame = STATE.SCHEDULE_BY_GAME[gameId];
    if (!targetGame) throw new Error(`Unknown target game ${gameId}`);
    const fullSchedule = STATE.SCHEDULE_BY_GAME;
    const replaySchedule = historicalScheduleForTarget(targetGame, fullSchedule);
    const selected = S.selectPregameGames({ targetGame, scheduleByGame: replaySchedule });
    const fullSelection = S.selectPregameGames({ targetGame, scheduleByGame: fullSchedule });
    const sameWeekGamesExcludedForNoVerifiedFinalTime = Object.values(fullSchedule)
      .filter(game => Number(game.week) === Number(targetGame.week) && String(game.game_id) !== String(gameId))
      .map(game => String(game.game_id));
    const key = `${Number(targetGame.week)}|${selected.cutoffWeek}|${selected.eligibleGameIds.join(',')}`;
    let base = targetContextCache.get(key);
    if (!base) {
      STATE.SCHEDULE_BY_GAME = replaySchedule;
      try { base = targetContextForGame(gameId); }
      finally { STATE.SCHEDULE_BY_GAME = fullSchedule; }
      targetContextCache.set(key, base);
    }
    const sourceCutoff = G.modelSourceCutoff(manifest, targetGame.kickoff_iso);
    const pregameCutoff = { ...base.study.pregameCutoff,
      targetGameId: String(gameId), targetKickoffIso: selected.targetKickoffIso,
      cutoffWeek: selected.cutoffWeek, holdoutApplied: selected.holdoutApplied,
      eligibleGameIds: selected.eligibleGameIds, eligibleGameCount: selected.eligibleGameIds.length,
      excludedSameWeekFutureGames: fullSelection.excludedSameWeekFutureGames,
      sameWeekGamesExcludedForNoVerifiedFinalTime,
      sourceAsOfKickoff: sourceCutoff.sourceAsOfKickoff,
      postKickoffOrUnverifiedSources: sourceCutoff.postKickoffOrUnverifiedSources };
    return { ...base, study: { ...base.study, pregameCutoff } };
  }
  return { STATE, targetContextForGame: cachedTargetContextForGame, manifest, statsByGame, raw,
    indexes: { rosterHistoryByPlayer, rosterIndex, injuryIndex }, sourceVintage: {
    sourceManifestFinishedAt: manifest.finishedAt || null,
    sourceFetchedAtByName: Object.fromEntries(Object.entries(manifest.sources || {}).map(([name, source]) => [name, source.fetchedAt || null])),
    sourceAsOfKickoff: false,
    classification: 'retrospective_reconstruction_from_currently_available_historical_datasets',
  } };
}

function buildDepthChartLinkageAudit(raw) {
  if (!raw || !Array.isArray(raw.weekly_rosters) || !Array.isArray(raw.depth_charts) || !Array.isArray(raw.schedules)) {
    throw new Error('Depth-chart linkage audit requires raw weekly_rosters, depth_charts, and schedules datasets.');
  }
  const schedules = N.normalizeSchedules(raw.schedules).filter(game =>
    Number(game.week) >= FIRST_WEEK && Number(game.week) <= LAST_WEEK &&
    String(game.season_type || game.game_type || 'REG').toUpperCase() === 'REG');
  const totals = { rosterRows: 0, rosterRowsWithId: 0, missingRosterId: 0,
    distinctDepthChartPlayerIds: 0, rosterRowsWithPlayerIdFoundInDepthCharts: 0,
    exactPlayerIdAndPositionMatches: 0, exactMatchesWithNumericRank: 0,
    playerIdFoundButPositionMismatch: 0, playerIdNotFound: 0, gamesAudited: 0,
    gamesWithoutValidKickoff: 0, timestampedSnapshotsSelected: 0 };
  const examples = [], rosterRows = [];
  const mismatchByRosterPosition = {}, mismatchByPositionPair = {}, mismatchByDepthPosition = {};
  const mismatchByRosterDepthPosition = {}, mismatchByRosterNgsPosition = {};
  const missingByRosterPosition = {}, missingReasonCounts = {};
  const depthChartsByTeam = new Map();
  for (const row of raw.depth_charts) {
    const team = String(row.team || row.club_code || '').toUpperCase();
    if (!team) continue;
    if (!depthChartsByTeam.has(team)) depthChartsByTeam.set(team, []);
    depthChartsByTeam.get(team).push(row);
  }
  for (const game of schedules) {
    const kickoff = Date.parse(game.kickoff_iso || '');
    if (!Number.isFinite(kickoff)) { totals.gamesWithoutValidKickoff++; continue; }
    const teams = new Set([game.home_team, game.away_team].filter(Boolean).map(x => String(x).toUpperCase()));
    const gameRosters = raw.weekly_rosters.filter(row =>
      Number(row.week) === Number(game.week) && teams.has(String(row.team || row.club || '').toUpperCase()));
    const latest = new Map();
    const gameDepthCharts = [...teams].flatMap(team => depthChartsByTeam.get(team) || []);
    for (const row of gameDepthCharts) {
      const timestamp = Date.parse(row.dt || '');
      const team = String(row.team || row.club_code || '').toUpperCase();
      const id = String(row.gsis_id || row.player_gsis_id || '').trim();
      const position = String(row.pos_abb || row.position || '').trim().toUpperCase();
      if (!Number.isFinite(timestamp) || timestamp > kickoff || !teams.has(team) || !id || !position) continue;
      const key = id + '|' + position + '|' + team;
      const prior = latest.get(key);
      if (!prior || timestamp > prior._timestamp) latest.set(key, { ...row, _timestamp: timestamp });
    }
    const snapshot = [...latest.values()];
    const audit = auditDepthChartLinkage(gameRosters, snapshot, gameDepthCharts, game.kickoff_iso);
    totals.gamesAudited++;
    totals.timestampedSnapshotsSelected += snapshot.length;
    for (const key of ['rosterRows','rosterRowsWithId','missingRosterId','distinctDepthChartPlayerIds',
      'rosterRowsWithPlayerIdFoundInDepthCharts','exactPlayerIdAndPositionMatches','exactMatchesWithNumericRank',
      'playerIdFoundButPositionMismatch','playerIdNotFound']) totals[key] += audit.join[key] || 0;
    for (const [key, count] of Object.entries(audit.join.mismatchByRosterPosition || {}))
      mismatchByRosterPosition[key] = (mismatchByRosterPosition[key] || 0) + count;
    for (const [key, count] of Object.entries(audit.join.mismatchByPositionPair || {}))
      mismatchByPositionPair[key] = (mismatchByPositionPair[key] || 0) + count;
    for (const [key, count] of Object.entries(audit.join.mismatchByDepthPosition || {}))
      mismatchByDepthPosition[key] = (mismatchByDepthPosition[key] || 0) + count;
    for (const [key, count] of Object.entries(audit.join.mismatchByRosterDepthPosition || {}))
      mismatchByRosterDepthPosition[key] = (mismatchByRosterDepthPosition[key] || 0) + count;
    for (const [key, count] of Object.entries(audit.join.mismatchByRosterNgsPosition || {}))
      mismatchByRosterNgsPosition[key] = (mismatchByRosterNgsPosition[key] || 0) + count;
    for (const [key, count] of Object.entries(audit.join.missingByRosterPosition || {}))
      missingByRosterPosition[key] = (missingByRosterPosition[key] || 0) + count;
    for (const [key, count] of Object.entries(audit.join.missingReasonCounts || {}))
      missingReasonCounts[key] = (missingReasonCounts[key] || 0) + count;
    if (examples.length < 100) examples.push(...audit.join.unmatchedExamples.slice(0, 100 - examples.length));
    rosterRows.push(...gameRosters);
  }
  return {
    weeklyRoster: sourceFieldProfile(rosterRows),
    depthCharts: sourceFieldProfile(raw.depth_charts),
    join: { ...totals, mismatchByRosterPosition, mismatchByPositionPair, mismatchByDepthPosition,
      mismatchByRosterDepthPosition, mismatchByRosterNgsPosition, missingByRosterPosition,
      missingReasonCounts, unmatchedExamples: examples },
    interpretation: '2026 timestamped depth-chart snapshots are selected separately for each game using only records with dt at or before kickoff; joins are diagnostic context, not participation evidence.'
  };
}
function sourceFieldProfile(rows = []) {
  const keys = new Set(), populated = {};
  for (const row of rows) for (const [key,value] of Object.entries(row || {})) {
    keys.add(key);
    if (value !== null && value !== undefined && value !== '') populated[key] = (populated[key] || 0) + 1;
  }
  return { rows: rows.length, fields: [...keys].sort(), populatedRowsByField: populated, sampleRows: rows.slice(0,3) };
}
function auditDepthChartLinkage(weeklyRosters = [], depthCharts = [], fullDepthCharts = depthCharts, kickoffIso = null) {
  const idOf = r => String(r?.gsis_id || r?.player_gsis_id || r?.player_id || '').trim();
  const espnOf = r => String(r?.espn_id || '').trim();
  const posOf = r => require('./prop-catalog').normalizePosition(r?.position || r?.pos_abb || '');
  const teamOf = r => String(r?.team || r?.club || r?.club_code || '').trim().toUpperCase();
  const rankOf = r => r?.depth_team ?? r?.pos_rank ?? r?.depth_rank ?? r?.rank ?? null;
  const index = (rows, keyOf) => {
    const map = new Map();
    for (const row of rows || []) { const key = keyOf(row); if (!key) continue;
      if (!map.has(key)) map.set(key, []); map.get(key).push(row); }
    return map;
  };
  const byId = index(depthCharts, idOf);
  const byIdTeam = index(depthCharts, d => idOf(d) && teamOf(d) ? idOf(d)+'|'+teamOf(d) : '');
  const byIdPosTeam = index(depthCharts, d => idOf(d) && posOf(d) && teamOf(d) ? idOf(d)+'|'+posOf(d)+'|'+teamOf(d) : '');
  const rawByIdTeam = index(fullDepthCharts, d => idOf(d) && teamOf(d) ? idOf(d)+'|'+teamOf(d) : '');
  const rawByEspnTeam = index(fullDepthCharts, d => espnOf(d) && teamOf(d) ? espnOf(d)+'|'+teamOf(d) : '');
  const cutoff = Date.parse(kickoffIso || '');
  let withId=0, exact=0, exactRank=0, idOnly=0, posMismatch=0, missingId=0;
  const examples=[], mismatchByPair={}, mismatchByRosterPosition={}, mismatchByDepthPosition={};
  const mismatchByRosterDepthPosition={}, mismatchByRosterNgsPosition={};
  const missingByRosterPosition={}, missingReasonCounts={};
  for (const r of weeklyRosters) {
    const id=idOf(r), pos=posOf(r), team=teamOf(r), espn=espnOf(r);
    if(!id){missingId++;continue;} withId++;
    const matches=byIdPosTeam.get(id+'|'+pos+'|'+team)||[];
    const any=(byIdTeam.get(id+'|'+team)||[]);
    if(matches.length) {
      exact++; if(matches.some(d=>rankOf(d)!=null&&Number.isFinite(Number(rankOf(d))))) exactRank++;
    } else if(any.length) {
      posMismatch++;
      const rawRoster=String(r?.position||'').trim().toUpperCase();
      const rosterDepth=String(r?.depth_chart_position||'').trim().toUpperCase() || '(blank)';
      const rosterNgs=String(r?.ngs_position||'').trim().toUpperCase() || '(blank)';
      mismatchByRosterPosition[rawRoster]=(mismatchByRosterPosition[rawRoster]||0)+1;
      mismatchByRosterDepthPosition[rosterDepth]=(mismatchByRosterDepthPosition[rosterDepth]||0)+1;
      mismatchByRosterNgsPosition[rosterNgs]=(mismatchByRosterNgsPosition[rosterNgs]||0)+1;
      const rawDepth=[...new Set(any.map(d=>String(d?.pos_abb||d?.position||'').trim().toUpperCase()))];
      const groups=[...new Set(any.map(d=>String(d?.pos_grp||'').trim().toUpperCase()).filter(Boolean))];
      const names=[...new Set(any.map(d=>String(d?.pos_name||'').trim()).filter(Boolean))];
      for(const dp of rawDepth) {
        const key=rawRoster+' -> '+dp; mismatchByPair[key]=(mismatchByPair[key]||0)+1;
        mismatchByDepthPosition[dp]=(mismatchByDepthPosition[dp]||0)+1;
      }
      if(examples.length<100) examples.push({classification:'position_mismatch',player:r.full_name||r.player_name||null,id,espnId:espn||null,team,
        rosterPosition:rawRoster,rosterDepthChartPosition:rosterDepth,rosterNgsPosition:rosterNgs,
        depthChartPositions:rawDepth,depthChartGroups:groups,depthChartPositionNames:names});
    } else {
      const rawRoster=String(r?.position||'').trim().toUpperCase();
      missingByRosterPosition[rawRoster]=(missingByRosterPosition[rawRoster]||0)+1;
      const rawRows=rawByIdTeam.get(id+'|'+team)||[];
      const beforeRows=rawRows.filter(d=>Number.isFinite(cutoff)&&Number.isFinite(Date.parse(d.dt||''))&&Date.parse(d.dt)<=cutoff);
      const afterRows=rawRows.filter(d=>Number.isFinite(cutoff)&&Number.isFinite(Date.parse(d.dt||''))&&Date.parse(d.dt)>cutoff);
      const espnRows=espn ? (rawByEspnTeam.get(espn+'|'+team)||[]) : [];
      const reason=rawRows.length ? (beforeRows.length ? 'raw_same_team_id_before_kickoff_not_in_selected_snapshot' :
        afterRows.length ? 'same_team_id_only_after_kickoff' : 'same_team_id_without_usable_timestamp') :
        espnRows.length ? 'espn_id_same_team_but_gsis_id_absent' : 'no_same_team_gsis_or_espn_match_in_source';
      missingReasonCounts[reason]=(missingReasonCounts[reason]||0)+1;
      if(examples.length<100) examples.push({classification:'missing_pregame_match',reason,player:r.full_name||r.player_name||null,id,
        espnId:espn||null,team,rosterPosition:rawRoster,
        rawSameTeamGsisRows:rawRows.length,rawSameTeamBeforeKickoff:beforeRows.length,
        rawSameTeamAfterKickoff:afterRows.length,sameTeamEspnRows:espnRows.length});
    }
    if(any.length) idOnly++;
  }
  const crossTeamIdOnly = weeklyRosters.filter(r => idOf(r) && !byIdTeam.has(idOf(r)+'|'+teamOf(r)) && byId.has(idOf(r))).length;
  return {weeklyRoster:sourceFieldProfile(weeklyRosters),depthCharts:sourceFieldProfile(depthCharts),
    join:{rosterRows:weeklyRosters.length,rosterRowsWithId:withId,missingRosterId:missingId,
      distinctDepthChartPlayerIds:byId.size,rosterRowsWithPlayerIdFoundInDepthCharts:idOnly,
      exactPlayerIdAndPositionMatches:exact,exactMatchesWithNumericRank:exactRank,
      playerIdFoundButPositionMismatch:posMismatch,playerIdNotFound:withId-idOnly,crossTeamIdOnly,
      mismatchByRosterPosition,mismatchByPositionPair:mismatchByPair,mismatchByDepthPosition,
      mismatchByRosterDepthPosition,mismatchByRosterNgsPosition,missingByRosterPosition,
      missingReasonCounts,unmatchedExamples:examples},
    interpretation:'Position mismatches and missing pregame joins are diagnostic only. Full-source presence checks never replace same-team, pre-kickoff snapshot matching.'};
}
function filterActiveCandidates(candidates = []) {
  return candidates.filter(candidate =>
    isAllowedActiveResearchPropForPosition(candidate.player?.position, candidate.prop));
}

function numericSnapTotal(row = {}) {
  return ['offense_snaps','offensive_snaps','defense_snaps','def_snaps','st_snaps','special_teams_snaps']
    .reduce((total, key) => total + (knownNumber(row[key]) ? Number(row[key]) : 0), 0);
}
function hasRecordedBoxScoreProduction(row) {
  if (!row || !row.stats || typeof row.stats !== 'object') return false;
  // Only normalized statistical fields count; identifiers and metadata never imply participation.
  return Object.values(row.stats).some(value => knownNumber(value) && Number(value) !== 0);
}
function classifyGameParticipation(player, { snapRows = [], statRow = null } = {}) {
  const samePlayerSnaps = snapRows.filter(row => String(row.gsis_id || row.player_id || '') === String(player.gsis_id || ''));
  const teamMatches = row => !player.team || !(row.team || row.recent_team) ||
    String(player.team).toUpperCase() === String(row.team || row.recent_team).toUpperCase();
  const matchingSnaps = samePlayerSnaps.filter(teamMatches);
  const hasPositiveSnaps = matchingSnaps.some(row => numericSnapTotal(row) > 0);
  const hasZeroSnapRecord = matchingSnaps.length > 0 && matchingSnaps.every(row => numericSnapTotal(row) === 0);
  if (hasPositiveSnaps) return { status: 'confirmed_participation', evidence: 'positive_snap_count', snapCount: matchingSnaps.reduce((n,row)=>n+numericSnapTotal(row),0) };
  if (statRow && teamMatches(statRow) && hasRecordedBoxScoreProduction(statRow)) return { status: 'confirmed_participation', evidence: 'box_score_stat_production', snapCount: null };
  if (hasZeroSnapRecord) return { status: 'zero_snap_record', evidence: 'snap_record_with_zero_snaps', snapCount: 0 };
  if (statRow && teamMatches(statRow)) return { status: 'box_score_record_no_positive_stat', evidence: 'box_score_row_without_positive_stat', snapCount: null };
  if (samePlayerSnaps.length || statRow) return { status: 'team_identity_mismatch', evidence: 'player_id_matched_but_team_did_not', snapCount: null };
  return { status: 'no_participation_evidence', evidence: 'no_matching_snap_or_box_score_record', snapCount: null };
}
function auditGameParticipation(roster, snapsByGame = {}, statsRows = []) {
  const snapRows = Object.values(snapsByGame || {}).flat();
  const statsByPlayer = new Map((statsRows || []).filter(row => row.gsis_id || row.player_id)
    .map(row => [String(row.gsis_id || row.player_id), row]));
  const snapRowsWithId = snapRows.filter(row => row.gsis_id || row.player_id);
  const snapIdentityStatuses = (status) => snapRows.filter(row => row.identity_match_status === status).length;
  const details = (roster || []).map(player => {
    const participation = classifyGameParticipation(player, {
      snapRows, statRow: statsByPlayer.get(String(player.gsis_id || '')) || null,
    });
    return { gsis_id: String(player.gsis_id || ''), name: player.full_name || player.player_name || null,
      position: player.position || null, team: player.team || null,
      depthRank: knownNumber(player.depth_rank) ? Number(player.depth_rank) : null, ...participation };
  });
  const count = status => details.filter(row => row.status === status).length;
  return { details, summary: {
    rosteredPlayers: details.length,
    confirmedParticipants: count('confirmed_participation'),
    positiveSnapEvidence: details.filter(row => row.evidence === 'positive_snap_count').length,
    boxScoreStatEvidence: details.filter(row => row.evidence === 'box_score_stat_production').length,
    zeroSnapRecords: count('zero_snap_record'),
    boxScoreRowsWithoutPositiveStat: count('box_score_record_no_positive_stat'),
    teamIdentityMismatches: count('team_identity_mismatch'),
    noParticipationEvidence: count('no_participation_evidence'),
    snapRows: snapRows.length,
    snapRowsWithPlayerId: snapRowsWithId.length,
    snapRowsWithoutPlayerId: snapRows.length - snapRowsWithId.length,
    snapIdentityConflicts: snapIdentityStatuses('pfr_gsis_conflict'),
    snapIdentityAmbiguous: snapRows.filter(row => String(row.identity_match_status || '').includes('ambiguous')).length,
    snapIdentityUnmatchedPfr: snapIdentityStatuses('unmatched_pfr_id'),
    boxScoreRows: (statsRows || []).length,
    boxScoreRowsWithPlayerId: (statsRows || []).filter(row => row.gsis_id || row.player_id).length,
    boxScoreRowsWithoutPlayerId: (statsRows || []).filter(row => !(row.gsis_id || row.player_id)).length,
    depthChartRankKnown: details.filter(row => row.depthRank != null).length,
    depthChartRank1: details.filter(row => row.depthRank === 1).length,
    depthChartRank2: details.filter(row => row.depthRank === 2).length,
    depthChartRank3Plus: details.filter(row => row.depthRank >= 3).length,
    participantDepthRankUnknown: details.filter(row => row.status === 'confirmed_participation' && row.depthRank == null).length,
  } };
}

function auditMarketWatchlist(players = [], { homeTeam, awayTeam, availabilityForPlayer = () => null } = {}) {
  const allowedTeams = new Set([homeTeam, awayTeam].map(team => String(team || '').toUpperCase()));
  return (players || []).map(player => {
    const availability = availabilityForPlayer(player) || {};
    const team = String(player.team || '').toUpperCase();
    return { gsis_id: player.gsis_id || null,
      name: player.full_name || player.player_name || player.name || null,
      team: player.team || null, position: player.position || null,
      depth_rank: player.depth_rank ?? null, bettingRole: player.bettingRole || null,
      evidence: player.bettingRoleEvidence || null,
      priorDefensiveSnaps: player.priorDefensiveSnaps ?? null,
      pregameAvailabilityStatus: availability.status || 'unknown',
      teamBelongsToMatchup: allowedTeams.has(team),
      marketStatus: 'not_verified_requires_sportsbook_listing' };
  }).sort((a, b) => String(a.team).localeCompare(String(b.team)) ||
    String(a.position).localeCompare(String(b.position)) || String(a.name).localeCompare(String(b.name)));
}


const MARKET_AUDIT_PROPS_BY_POS = Object.freeze({
  QB: ['passing_yards','completions','interceptions','attempts','longest_pass','rushing_yards','longest_rush','rush_attempts','passing_tds'],
  RB: ['rushing_yards','longest_rush','rush_attempts','receiving_yards','rush_rec_yards','receptions','longest_reception'],
  FB: ['rushing_yards','longest_rush','rush_attempts','receiving_yards','rush_rec_yards','receptions','longest_reception'],
  WR: ['receiving_yards','receptions','longest_reception'],
  TE: ['receiving_yards','receptions','longest_reception'],
  DL: ['sacks'], LB: ['sacks'], DB: ['sacks'],
  K: ['fg_made','fg_attempts'],
});

function marketDataSource(prop) {
  if (['longest_pass','longest_rush','longest_reception'].includes(prop)) return 'play_by_play_reconciled';
  if (prop === 'rush_rec_yards') return 'derived_from_player_game_rushing_and_receiving_yards';
  return 'nflverse_player_game_stats';
}

function buildMarketCoverageAudit({ players = [], studyPlayers = {} } = {}) {
  const byPosition = {};
  const playerMarkets = [];
  for (const player of players || []) {
    const id = String(player?.gsis_id || player?.player_id || '');
    if (!id) continue;
    const position = String(player.position || '').toUpperCase();
    const props = MARKET_AUDIT_PROPS_BY_POS[position] || [];
    if (!props.length) continue;
    const studyPlayer = studyPlayers[id] || null;
    const fullGames = Array.isArray(studyPlayer?.fullGames) ? studyPlayer.fullGames : [];
    const markets = {};
    for (const prop of props) {
      const tendency = studyPlayer?.tendencies?.[prop] || null;
      const usableObservations = Number.isFinite(Number(tendency?.n)) ? Number(tendency.n) : 0;
      const last5Usable = Number.isFinite(Number(tendency?.last5N)) ? Number(tendency.last5N) : 0;
      const row = markets[prop] = {
        source: marketDataSource(prop),
        usableObservations,
        priorAppearances: fullGames.length,
        last5Usable,
        last5AppearanceCount: Number.isFinite(Number(tendency?.last5AppearanceN))
          ? Number(tendency.last5AppearanceN) : Math.min(5, fullGames.length),
        fourUsableAppearances: usableObservations >= 4,
        last5Complete: tendency?.last5Complete === true,
        status: usableObservations > 0 ? 'historical_observations_available' : 'no_verified_historical_observations',
      };
      const posSummary = byPosition[position] ||= {};
      const summary = posSummary[prop] ||= {
        playerGameEntries: 0, withAnyHistory: 0, withFourUsableAppearances: 0,
        withFiveComplete: 0, totalUsableObservations: 0, totalPriorAppearances: 0,
      };
      summary.playerGameEntries++;
      if (usableObservations > 0) summary.withAnyHistory++;
      if (row.fourUsableAppearances) summary.withFourUsableAppearances++;
      if (row.last5Complete) summary.withFiveComplete++;
      summary.totalUsableObservations += usableObservations;
      summary.totalPriorAppearances += fullGames.length;
    }
    playerMarkets.push({
      gsis_id: id,
      name: player.full_name || player.player_name || player.name || null,
      team: player.team || null,
      position,
      bettingRole: player.bettingRole || player.bettingRoleEvidence || null,
      priorAppearances: fullGames.length,
      markets,
    });
  }
  for (const props of Object.values(byPosition)) {
    for (const summary of Object.values(props)) {
      summary.averageUsableObservations = summary.playerGameEntries
        ? Number((summary.totalUsableObservations / summary.playerGameEntries).toFixed(2)) : 0;
    }
  }
  return {
    scope: 'pregame_player_game_market_history',
    researchPlayerGameEntries: playerMarkets.length,
    marketPlayerRows: Object.values(byPosition).reduce((sum, props) =>
      sum + Object.values(props).reduce((n, row) => n + row.playerGameEntries, 0), 0),
    byPosition,
    players: playerMarkets,
    interpretation: 'Historical observations are drawn only from the target-specific pregame study. Four usable observations means four known market values, not merely four roster or snap appearances. Sportsbook availability is not verified.',
  };
}

function aggregateMarketCoverageAudits(audits = []) {
  const byPosition = {};
  let researchPlayerGameEntries = 0;
  let marketPlayerRows = 0;
  for (const audit of audits || []) {
    if (!audit) continue;
    researchPlayerGameEntries += Number(audit.researchPlayerGameEntries || 0);
    marketPlayerRows += Number(audit.marketPlayerRows || 0);
    for (const [position, props] of Object.entries(audit.byPosition || {})) {
      const targetProps = byPosition[position] ||= {};
      for (const [prop, values] of Object.entries(props || {})) {
        const target = targetProps[prop] ||= {
          playerGameEntries: 0, withAnyHistory: 0, withFourUsableAppearances: 0,
          withFiveComplete: 0, totalUsableObservations: 0, totalPriorAppearances: 0,
        };
        for (const key of Object.keys(target)) target[key] += Number(values[key] || 0);
      }
    }
  }
  for (const props of Object.values(byPosition)) {
    for (const summary of Object.values(props)) {
      summary.averageUsableObservations = summary.playerGameEntries
        ? Number((summary.totalUsableObservations / summary.playerGameEntries).toFixed(2)) : 0;
    }
  }
  return {
    scope: 'sum_of_target_game_pregame_player_market_entries_not_unique_people',
    researchPlayerGameEntries,
    marketPlayerRows,
    byPosition,
    interpretation: 'A player appearing in multiple target games is counted once per target-game pregame cutoff. This preserves the historical information set and is not a unique-player count.',
  };
}

function replayGame({ game, STATE, targetContextForGame, statsByGame, indexes, researchHook = null, researchCandidateBuilder = null }) {
  if (researchCandidateBuilder && !researchHook) throw new Error("Experimental builder requires pre-outcome capture");
  const target = targetContextForGame(game.game_id);
  const cutoffAudit = assertCutoff(game, game, STATE.SCHEDULE_BY_GAME, target.study?.pregameCutoff);
  const roster = (STATE.WEEKLY_ROSTER_BY_GAME[game.game_id] || []).filter(r => !isExcludedPlayer(r));
  // Experimental runs use the same stricter input universe for every ranking method.
  // The existing report path is unchanged.
  const allowedIds = researchHook ? target.study.pregameCutoff.eligibleGameIds : null;
  const restrict = source => Object.fromEntries(allowedIds.map(id => [id, source[id]]).filter(([,v]) => v != null));
  const pregameSchedule = researchHook ? restrict(STATE.SCHEDULE_BY_GAME) : STATE.SCHEDULE_BY_GAME;
  const pregameStats = researchHook ? restrict(statsByGame) : statsByGame;
  const bettingUniverse = buildPregameBettingUniverse({ roster,
    snapsByGame: target.snapsByGame || {}, scheduleByGame: pregameSchedule,
    statsByGame: pregameStats, kickoffIso: game.kickoff_iso, excludePlayer: isExcludedPlayer,
    availabilityForPlayer: player => G.reconcileInjury({ injuriesRows: STATE.INJURIES,
      rosterRows: STATE.ROSTERS, gsisId: player.gsis_id, week: Number(game.week), kickoffIso: game.kickoff_iso }) });
  const researchRoster = researchCandidateBuilder
    ? [...bettingUniverse.players, ...bettingUniverse.defensiveSackResearch, ...bettingUniverse.kickerFieldGoalResearch]
    : bettingUniverse.players;
  const audits = PlayerAudit.auditGameRoster({ roster: researchRoster, study: target.study,
    snapsByGame: target.snapsByGame || {}, snapsByPlayer: snapsByPlayerIndex(target.snapsByGame || {}),
    rosterHistory: STATE.ROSTERS, rosterHistoryByPlayer: indexes.rosterHistoryByPlayer,
    injuriesRows: STATE.INJURIES, rosterRows: STATE.ROSTERS,
    injuryIndex: indexes.injuryIndex, rosterIndex: indexes.rosterIndex,
    scheduleByGame: STATE.SCHEDULE_BY_GAME, week: Number(game.week), kickoffIso: game.kickoff_iso });
  const auditById = new Map(audits.map(a => [String(a.gsis_id), a]));
  const eligible = [], holds = { out: 0, questionable: 0, unknown: 0, researchReview: 0 };
  for (const player of researchRoster) {
    const audit = auditById.get(String(player.gsis_id));
    const injury = audit?.injury || G.reconcileInjury({ injuriesRows: STATE.INJURIES,
      rosterRows: STATE.ROSTERS, injuryIndex: indexes.injuryIndex, rosterIndex: indexes.rosterIndex,
      gsisId: player.gsis_id, week: Number(game.week), kickoffIso: game.kickoff_iso });
    if (injury.status === 'out') holds.out++;
    else if (injury.status === 'questionable') holds.questionable++;
    else if (injury.status !== 'available') holds.unknown++;
    if (audit?.reviewRequired) holds.researchReview++;
    const status = G.eligible({ injury, team: player.team, week: Number(game.week) });
    if (status.ok && audit && !audit.reviewRequired && !audit.hardOut) eligible.push({ ...player, injury, playerAudit: audit });
  }
  const pick = eligible.length && !researchCandidateBuilder ? P.pickGame({ gameId: game.game_id, study: target.study,
    propTrust: target.study.propTrust || {}, eligiblePlayers: eligible,
    weights: DEFAULT_WEIGHTS,
    gameCtx: { roof: game.roof, spread: game.spread_line, homeTeam: game.home_team, awayTeam: game.away_team },
    tdContext: target.tdContext, pbpByGame: target.pbpByGame, ftnByGame: target.ftnByGame,
    playersByGsis: STATE.PLAYERS_BY_GSIS, skipGoodUpto: true }) : null;
  const rawCandidates = pick?.candidateProps?.length ? pick.candidateProps : (pick ? [pick] : []);
  // Apply today's approved market scope before ranking or grading. The broad
  // research catalog is deliberately not a prediction eligibility list.
  const researchContext = researchHook ? { gameId: String(game.game_id), week: Number(game.week),
    homeTeam: game.home_team, awayTeam: game.away_team, kickoff: game.kickoff_iso,
    cutoff: target.study.pregameCutoff, studyPlayers: target.study.players || {},
    scheduleByGame: pregameSchedule, statsByGame: pregameStats,
    pbpByGame: restrict(STATE.PBP_BY_GAME), snapsByGame: restrict(STATE.SNAPS_BY_GAME) } : null;
  const candidates = researchCandidateBuilder
    ? researchCandidateBuilder({ ...researchContext, eligiblePlayers: eligible })
    : filterActiveCandidates(rawCandidates);
  if (researchHook) {
    // Synchronous callback must persist its selection before target outcomes are read.
    researchHook({ ...researchContext, candidates });
  }
  // Use target-game snap rows for postgame diagnostics. target.snapsByGame contains
  // only eligible prior-game history and must not be mistaken for this game's snaps.
  const participationAudit = auditGameParticipation(roster, STATE.SNAPS_BY_GAME[game.game_id] || [],
    statsByGame[game.game_id] || []);
  const participatingIds = new Set(participationAudit.details
    .filter(row => row.status === 'confirmed_participation').map(row => row.gsis_id));
  // Historical candidate selection must not use target-game snaps or box scores:
  // those are post-kickoff facts. Keep the participation audit diagnostic only.

  const marketCoverageAudit = buildMarketCoverageAudit({
    players: [...bettingUniverse.players, ...bettingUniverse.defensiveSackResearch, ...bettingUniverse.kickerFieldGoalResearch],
    studyPlayers: target.study?.players || {},
  });
  const actualByPlayer = new Map((statsByGame[game.game_id] || []).map(row => [String(row.gsis_id || ''), row]));
  const records = candidates.map((candidate, index) => {
    const playerId = String(candidate.player?.gsis_id || '');
    const actualRow = actualByPlayer.get(playerId);
    const actualRows = researchCandidateBuilder ? (statsByGame[game.game_id] || []).filter(row => String(row.gsis_id || '') === playerId) : null;
    const targetPbp = STATE.PBP_BY_GAME[game.game_id] || [];
    const invalidResearchActual = researchCandidateBuilder && (actualRows.length !== 1 ||
      actualRow?.team !== candidate.player.team ||
      (['longest_reception','longest_pass','longest_rush'].includes(candidate.prop) && !targetPbp.length));
    const actual = invalidResearchActual ? null : researchCandidateBuilder && candidate.prop === 'pass_rush_yards'
      ? (knownNumber(actualRow?.stats?.passing_yards) && knownNumber(actualRow?.stats?.rushing_yards)
        ? Number(actualRow.stats.passing_yards) + Number(actualRow.stats.rushing_yards) : null)
      : actualValueForProp({ prop: candidate.prop, playerId, statRow: actualRow,
      pbpRows: targetPbp });
    return { gameId: game.game_id, week: Number(game.week),
      matchup: `${game.away_team} @ ${game.home_team}`, kickoff: game.kickoff_iso,
      evidenceMode: 'retrospective_reconstruction_not_contemporaneous_frozen_prediction',
      sourceAsOfKickoff: false, cutoffAudit,
      candidateRank: null,
      playerId, player: candidate.player?.full_name || candidate.player?.name || playerId,
      team: candidate.player?.team || null, position: candidate.player?.position || null,
      prop: candidate.prop, marketType: candidate.marketType || 'over_under',
      referenceThreshold: candidate.usualNumber,
      recommendedSide: candidate.recommendedSide, last5: candidate.last5,
      n: candidate.n, evidence: candidate.evidence, projection: candidate.projection,
      actual, actualStatus: actual === null ? 'missing_actual' : 'available',
      outcomes: gradeCandidate(candidate, actual),
    };
  });
  const rankedRecords = rankCandidates(records).map((record, index) => ({ ...record, candidateRank: index + 1 }));
  return { game: { gameId: game.game_id, week: Number(game.week),
    matchup: `${game.away_team} @ ${game.home_team}`, kickoff: game.kickoff_iso },
    cutoffAudit, rosterCount: roster.length, bettingUniverse: bettingUniverse.summary,
    bettingUniverseAudit: {
      offensivePlayers: bettingUniverse.players.map(player => {
        // Reuse the injury adjudication already computed for this research player.
        // Re-scanning full season injury and roster datasets here for every player
        // would multiply the same lookup thousands of times per replay.
        const availability = auditById.get(String(player.gsis_id))?.injury || null;
        return { gsis_id: player.gsis_id, name: player.full_name || player.player_name || player.name || null,
          team: player.team || null, position: player.position || null, depth_rank: player.depth_rank ?? null,
          bettingRole: player.bettingRole, evidence: player.bettingRoleEvidence,
          priorOffensiveSnaps: player.priorOffensiveSnaps ?? null,
          priorPassingAttempts: player.priorPassingAttempts ?? null,
          pregameAvailabilityStatus: availability?.status || 'unknown',
          teamBelongsToMatchup: [game.home_team, game.away_team].map(x => String(x).toUpperCase())
            .includes(String(player.team || '').toUpperCase()) };
      }).sort((a, b) => String(a.team).localeCompare(String(b.team)) ||
        String(a.position).localeCompare(String(b.position)) || String(a.name).localeCompare(String(b.name))),
      defensiveSnapRoleWatch: auditMarketWatchlist(bettingUniverse.defensiveSackResearch, {
        homeTeam: game.home_team, awayTeam: game.away_team,
        availabilityForPlayer: player => G.reconcileInjury({ injuriesRows: STATE.INJURIES,
          rosterRows: STATE.ROSTERS, injuryIndex: indexes.injuryIndex, rosterIndex: indexes.rosterIndex,
          gsisId: player.gsis_id, week: Number(game.week), kickoffIso: game.kickoff_iso })
      }),
      startingKickerRoleWatch: auditMarketWatchlist(bettingUniverse.kickerFieldGoalResearch, {
        homeTeam: game.home_team, awayTeam: game.away_team,
        availabilityForPlayer: player => G.reconcileInjury({ injuriesRows: STATE.INJURIES,
          rosterRows: STATE.ROSTERS, injuryIndex: indexes.injuryIndex, rosterIndex: indexes.rosterIndex,
          gsisId: player.gsis_id, week: Number(game.week), kickoffIso: game.kickoff_iso })
      }).map(player => ({ ...player, priorDefensiveSnaps: null })),
      marketCoverageAudit,
      defensiveSnapRoleWatchCount: bettingUniverse.defensiveSackResearch.length,
      startingKickerRoleWatchCount: bettingUniverse.kickerFieldGoalResearch.length,
      teamAssignmentMismatchCount: [
        ...bettingUniverse.players,
        ...bettingUniverse.defensiveSackResearch,
        ...bettingUniverse.kickerFieldGoalResearch
      ].filter(player => ![game.home_team, game.away_team].map(x => String(x).toUpperCase())
        .includes(String(player.team || '').toUpperCase())).length,
      sportsbookMarketAvailabilityVerified: false
    },
    participantCount: participatingIds.size, participationAudit: participationAudit.summary, eligiblePlayerCount: eligible.length,
    holds, auditCounts: { total: audits.length, reviewRequired: audits.filter(a => a.reviewRequired).length,
      hardOut: audits.filter(a => a.hardOut).length },
    candidateCount: rankedRecords.length, topCandidate: rankedRecords.find(r => r.candidateRank === 1) || null,
    candidates: rankedRecords };
}

async function main() {
  const initialized = initializeHistoricalState();
  const { STATE, targetContextForGame, statsByGame, indexes, manifest, sourceVintage, raw } = initialized;
  const scheduledGamesInScope = Object.values(STATE.SCHEDULE_BY_GAME).filter(game =>
    Number(game.week) >= FIRST_WEEK && Number(game.week) <= LAST_WEEK);
  const games = scheduledGamesInScope.filter(completed)
    .sort((a,b) => Date.parse(a.kickoff_iso || '') - Date.parse(b.kickoff_iso || '') ||
      String(a.game_id).localeCompare(String(b.game_id)));
  if (!games.length) throw new Error('No completed regular-season games found in Weeks 1–14.');
  const replayed = [];
  for (let index = 0; index < games.length; index++) {
    const game = games[index];
    replayed.push(replayGame({ game, STATE, targetContextForGame, statsByGame, indexes }));
    if ((index + 1) % 10 === 0 || index + 1 === games.length) {
      console.log('HISTORICAL_REPLAY_PROGRESS ' + JSON.stringify({ completed: index + 1, total: games.length }));
    }
  }
  const candidates = replayed.flatMap(x => x.candidates);
  const weeks = {};
  for (let week = FIRST_WEEK; week <= LAST_WEEK; week++) {
    const rows = candidates.filter(row => row.week === week);
    weeks[week] = { games: replayed.filter(x => x.game.week === week).length,
      gamesWithCandidates: replayed.filter(x => x.game.week === week && x.candidateCount > 0).length,
      candidateRecords: rows.length, candidates: aggregate(rows) };
  }
  const holdoutRows = candidates.filter(row => row.week >= HOLDOUT_START_WEEK && row.week <= HOLDOUT_END_WEEK);
  const methods = aggregate(candidates);
  const restrictedMethods = aggregate(holdoutRows);
  const bettingUniverseTotals = replayed.reduce((out, game) => {
    for (const [key, value] of Object.entries(game.bettingUniverse || {})) {
      if (typeof value === 'number') out[key] = (out[key] || 0) + value;
      else if (key === 'byPosition' || key === 'excluded') {
        out[key] ||= {};
        for (const [subKey, subValue] of Object.entries(value || {})) out[key][subKey] = (out[key][subKey] || 0) + subValue;
      }
    }
    return out;
  }, {});
  const rankingValidation = {
    allWeeks: {
      rankedCandidates: methods.model_recommended.topRanked.candidates,
      graded: methods.model_recommended.topRanked.graded,
      modelHitRate: methods.model_recommended.topRanked.hitRate,
      last5MajorityHitRate: methods.last5_majority.topRanked.hitRate,
      seasonMajorityHitRate: methods.season_majority.topRanked.hitRate,
      modelMinusLast5: methods.model_recommended.topRanked.hitRate == null || methods.last5_majority.topRanked.hitRate == null
        ? null : methods.model_recommended.topRanked.hitRate - methods.last5_majority.topRanked.hitRate,
      modelMinusSeason: methods.model_recommended.topRanked.hitRate == null || methods.season_majority.topRanked.hitRate == null
        ? null : methods.model_recommended.topRanked.hitRate - methods.season_majority.topRanked.hitRate,
      matchedComparisons: matchedTopRankedComparisons(candidates),
    },
    restrictedHistoryWeeks11to14: {
      rankedCandidates: restrictedMethods.model_recommended.topRanked.candidates,
      graded: restrictedMethods.model_recommended.topRanked.graded,
      modelHitRate: restrictedMethods.model_recommended.topRanked.hitRate,
      last5MajorityHitRate: restrictedMethods.last5_majority.topRanked.hitRate,
      seasonMajorityHitRate: restrictedMethods.season_majority.topRanked.hitRate,
      modelMinusLast5: restrictedMethods.model_recommended.topRanked.hitRate == null || restrictedMethods.last5_majority.topRanked.hitRate == null
        ? null : restrictedMethods.model_recommended.topRanked.hitRate - restrictedMethods.last5_majority.topRanked.hitRate,
      modelMinusSeason: restrictedMethods.model_recommended.topRanked.hitRate == null || restrictedMethods.season_majority.topRanked.hitRate == null
        ? null : restrictedMethods.model_recommended.topRanked.hitRate - restrictedMethods.season_majority.topRanked.hitRate,
      matchedComparisons: matchedTopRankedComparisons(holdoutRows),
    },
    interpretation: 'This ranking has not been validated as a predictive improvement. Compare it with all simple baselines on identical candidate and threshold records.',
  };
  const report = {
    schemaVersion: 1,
    reportType: 'historical_replay_not_frozen_walk_forward',
    season: 2026, weeks: [FIRST_WEEK, LAST_WEEK],
    restrictedHistoryWeeks: [HOLDOUT_START_WEEK, HOLDOUT_END_WEEK],
    generatedAt: new Date().toISOString(),
    modelVersion: process.env.GITHUB_SHA || null,
    sourceVintage,
    probabilityStatus: 'not_calibrated',
    rankingPolicy: 'current_candidate_ranking_wilson_lower_bound_v1',
    rankingInterpretation: 'Candidates are ranked by current production code candidate-ranking.js using the candidate recent and season Wilson lower bounds. This is retrospective reconstruction, not a contemporaneous prediction.',
    thresholdStatus: 'model_reference_threshold_not_sportsbook_line',
    blindStatus: 'not_a_fully_blind_test_some_2026_results_were_visible_during_system_development',
    methods,
    rankingValidation,
    activeMarketScope: require('./prop-catalog').ACTIVE_RESEARCH_PROPS_BY_POS,
    marketCoverageAudit: aggregateMarketCoverageAudits(replayed.map(game => game.bettingUniverseAudit?.marketCoverageAudit)),
    marketValueSourceAudit: buildMarketValueSourceAudit({ stats: STATE.STATS, pbp: STATE.PBP }),
    depthChartLinkageAudit: buildDepthChartLinkageAudit(raw),
    eligibilityGate: 'current production four-usable-appearance gate; no global relaxation',
    bySide: groupedSummaries(candidates, row => row.recommendedSide),
    byPosition: groupedSummaries(candidates, row => row.position),
    byProp: groupedSummaries(candidates, row => row.prop),
    byPropSide: groupedSummaries(candidates, row => row.prop && row.recommendedSide ? `${row.prop}|${row.recommendedSide}` : null),
    byPositionPropSide: groupedSummaries(candidates, row => row.position && row.prop && row.recommendedSide
      ? `${row.position}|${row.prop}|${row.recommendedSide}` : null),
    restrictedHistoryCohort: { weeks: [HOLDOUT_START_WEEK, HOLDOUT_END_WEEK], candidates: restrictedMethods,
      status: 'history_cutoff_capped_at_week_10_not_an_untouched_holdout' },
    byWeek: weeks,
    coverage: { scheduledGamesInScope: scheduledGamesInScope.length,
      completedGamesInScope: games.length, incompleteGamesSkipped: scheduledGamesInScope.length - games.length,
      replayedGames: replayed.length, gamesWithCandidates: replayed.filter(x => x.candidateCount > 0).length,
      candidateRecords: candidates.length,
      topRankedCandidates: candidates.filter(x => x.candidateRank === 1).length,
      gamesWithNoEligiblePlayers: replayed.filter(x => x.eligiblePlayerCount === 0).length,
      gamesWithNoCandidates: replayed.filter(x => x.candidateCount === 0).length,
      cutoffFailures: 0,
      totalEligiblePlayers: replayed.reduce((n,x)=>n+x.eligiblePlayerCount,0),
      totalRosterRows: replayed.reduce((n,x)=>n+x.rosterCount,0),
      bettingUniverse: bettingUniverseTotals,
      totalConfirmedParticipants: replayed.reduce((n,x)=>n+(x.participantCount || 0),0),
      participation: replayed.reduce((out,x)=>{ for(const [k,v] of Object.entries(x.participationAudit || {})) out[k]=(out[k]||0)+v; return out; },{}),
      holds: replayed.reduce((out,x)=>{ for(const [k,v] of Object.entries(x.holds)) out[k]=(out[k]||0)+v; return out; },{}) },
    notes: [
      'This is a retrospective reconstruction using currently available historical datasets, not an immutable pregame prediction.',
      'The source files were fetched after the target games; sourceAsOfKickoff is false and no contemporaneous source-vintage claim is made.',
      'Target-game statistics, play-by-play and snaps are used only for grading; target and later games are excluded from each target study.',
      'Same-week games are conservatively excluded from the replay history because the schedule source does not provide a verified final timestamp proving they ended before a later same-day kickoff.',
      'Weeks 11–14 use the repository restricted-history cutoff (history capped at Week 10), but are not an untouched holdout because the implementation was developed after those games and some outcomes were previously examined.',
      'Weeks 1–10 are development replay, not an untouched blind test. Prior development exposure to some season results is known.',
      'Target-game snaps and box-score production are postgame diagnostics only; they do not select or exclude historical pregame candidates. Participation evidence is reported separately to audit weekly-roster coverage.',
      'The betting research universe is position-aware: one pregame-identified starting QB per team; RB/WR/TE with prior offensive snaps in their last five recorded appearances or pregame depth rank 1; offensive linemen and unrelated roster positions are excluded from prop research.',
      'Defenders with prior defensive snaps and depth-rank-1 kickers are reported in separate market-watch pools. They are not assumed to have sportsbook markets; an actual sportsbook listing must be verified before researching a sack or field-goal prop.',
      'Depth-chart rank is retained as contextual evidence for participants; it is not used alone to infer actual participation.',
      'A player with no snap or box-score evidence is classified as no participation evidence, not conclusively inactive; incomplete source coverage remains a limitation.',
      'Availability is fail-closed: out, doubtful, questionable and unknown statuses are not treated as healthy; missing injury records remain unknown.',
      'Player audits requiring verification are held; this historical replay does not run retrospective web/news searches.',
      'Only current ACTIVE_RESEARCH_PROPS_BY_POS markets are included; the broader catalog is excluded.',
      'The current four-usable-appearance eligibility gate is unchanged. Zero-coverage weeks remain explicit.',
      'All generated thresholds are model reference thresholds, not sportsbook lines. Hit rates are not calibrated probabilities or ROI.',
      'Candidate records from the same game/player are correlated and are not independent betting opportunities.',
      'The selected candidate hit rate is reported against always-over, always-under, last-five-majority and season-majority baselines on the same candidate/threshold set. A matching hit rate is not evidence of incremental predictive lift.',
      'Anytime touchdown is a yes/no scorer market. It is never emitted as an under; only positive yes signals are eligible for ranking.',
      'Default matchup-adjustment weights are all zero. This replay does not validate the predictive value of opponent adjustments.',
      'The optional good-up-to threshold scan is skipped because it does not affect candidate ranking or the recommended side.',
      'Default model weights are used; no tuned weights or post-season fit is loaded.',
    ],
    games: replayed,
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  const summary = [
    '# Gridiron Edge historical replay (Weeks 1–14)',
    '',
    `- Scheduled games in scope: **${report.coverage.scheduledGamesInScope}**`,
    `- Completed games replayed: **${report.coverage.replayedGames}**`,
    `- Incomplete games skipped: **${report.coverage.incompleteGamesSkipped}**`,
    `- Games with candidates: **${report.coverage.gamesWithCandidates}**`,
    `- Candidate records: **${report.coverage.candidateRecords}**`,
    `- Weeks 11–14 restricted-history candidates: **${holdoutRows.length}**`,
    `- Source as-of kickoff: **false (retrospective source vintage)**`,
    '',
    '## Model-recommended side',
    '',
    '| Scope | Candidates | Graded | Hits | Misses | Pushes | Missing | Hit rate |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...[['Weeks 1–14', report.methods.model_recommended.allCandidates],
      ['Weeks 1–14 current-code top-ranked', report.methods.model_recommended.topRanked],
        ['Weeks 11–14 restricted-history cohort', report.restrictedHistoryCohort.candidates.model_recommended.allCandidates],
      ['Weeks 11–14 current-code top-ranked', report.restrictedHistoryCohort.candidates.model_recommended.topRanked]]
      .map(([label, row]) => `| ${label} | ${row.candidates} | ${row.graded} | ${row.hits} | ${row.misses} | ${row.pushes} | ${row.missingActual} | ${row.hitRate == null ? '—' : (row.hitRate*100).toFixed(1)+'%'} |`),
    '',
    '## Recommended side split',
    '',
    '| Side | Candidates | Graded | Hits | Misses | Pushes | Hit rate |',
    '|---|---:|---:|---:|---:|---:|---:|',
    ...['over','under'].map(side => {
      const row = report.bySide[side]?.allCandidates || summarize([], 'model_recommended');
      return `| ${side} | ${row.candidates} | ${row.graded} | ${row.hits} | ${row.misses} | ${row.pushes} | ${row.hitRate == null ? '—' : (row.hitRate*100).toFixed(1)+'%'} |`;
    }),
    '',
    '## Important interpretation',
    '',
    'This is not a fully blind test or a true walk-forward result. Current historical source files are used to reconstruct each target cutoff; the report is explicitly retrospective. Weeks 11–14 are reported separately because the historical information cutoff is capped at Week 10; this is not an untouched holdout.',
  ].join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  console.log('HISTORICAL_REPLAY_COVERAGE ' + JSON.stringify(report.coverage));
  console.log('HISTORICAL_REPLAY_RESULTS ' + JSON.stringify(report.methods));
  console.log('HISTORICAL_REPLAY_RESTRICTED_HISTORY ' + JSON.stringify(report.restrictedHistoryCohort));
  console.log(`Historical replay complete: ${report.coverage.replayedGames} games, ${report.coverage.candidateRecords} candidates.`);
}
if (require.main === module) {
  try { main().catch(error => { console.error('Historical replay failed:', error); process.exit(1); }); }
  catch (error) { console.error('Historical replay failed:', error); process.exit(1); }
}

module.exports = { initializeHistoricalState, MARKET_AUDIT_PROPS_BY_POS, marketDataSource, buildMarketCoverageAudit, aggregateMarketCoverageAudits, auditMarketWatchlist, auditDepthChartLinkage, buildDepthChartLinkageAudit, sourceFieldProfile, completed, gradeCandidate, summarize, aggregate, matchedMethodComparison, matchedTopRankedComparisons, groupedSummaries, historicalScheduleForTarget, actualValueForProp, assertCutoff, replayGame, filterActiveCandidates, numericSnapTotal, hasRecordedBoxScoreProduction, classifyGameParticipation, auditGameParticipation };


