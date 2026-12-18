'use strict';
const express = require('express');
const path = require('path');
const fs = require('fs');

const G = require('./gaps');
const S = require('./study');
const P = require('./picks');
const { isExcludedPlayer } = require('./prop-catalog');
const { buildPregameBettingUniverse } = require('./betting-universe');
const N = require('./normalize');
const M = require('./matchup');
const A = require('./automation');
const { phaseFor } = require('./phase');
const { cleanActiveCandidate, activePick, pregamePickView, isVerifiedFrozenMatchup } = require('./pregame-view');

const app = express();
const IS_SERVERLESS = Boolean(process.env.VERCEL);
app.use(express.json({ limit: '50mb' }));
app.use(express.static(__dirname));

const STATE = {
  CURRENT_WEEK: null, SCHEDULE_BY_GAME: {}, STATS: [], PBP: [], SNAPS: [],
  INJURIES: [], ESPN_INJURIES: null, ROSTERS: [], PLAYERS_INDEX: new Map(), PLAYERS_BY_GSIS: {},
  PBP_BY_GAME: {}, FTN_BY_GAME: {}, SNAPS_BY_GAME: {}, WEEKLY_ROSTER_BY_GAME: {},
  PICKS_BY_GAME: {}, PROPS_BY_GAME: {}, PLAYER_AUDITS_BY_GAME: {}, STUDY: null, PROP_TRUST: {}, PLAYERS_POS: {}, SNAP_IDENTITY_AUDIT: null, scoreboard: null,
};

function loadData() {
  const dataDir = path.join(__dirname, 'data');
  if (!fs.existsSync(dataDir)) throw new Error('NFL data directory is missing. Build or provision the validated data bundle before serving picks.');
  const read = (name) => {
    const p = path.join(dataDir, name + '.json');
    if (!fs.existsSync(p)) { console.warn(`missing data/${name}.json`); return []; }
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  };
  return {
    stats_player: read('stats_player'), pbp: read('pbp'), snap_counts: read('snap_counts'),
    schedules: read('schedules'), weekly_rosters: read('weekly_rosters'),
    depth_charts: read('depth_charts'), injuries: read('injuries'),
    players: read('players'), ftn_charting: read('ftn_charting'), espn_injuries: read('espn_injuries'),
  };
}


function targetContextForGame(gameId) {
  const targetGame = STATE.SCHEDULE_BY_GAME[gameId];
  if (!targetGame) throw new Error(`Cannot build target context for unknown game ${gameId}`);
  const built = S.buildTargetGameStudy({
    targetGame, scheduleByGame: STATE.SCHEDULE_BY_GAME, stats: STATE.STATS,
    snapsByGame: STATE.SNAPS_BY_GAME, pbp: STATE.PBP,
  });
  const eligible = new Set(built.eligibleGameIds);
  const pbpByGame = Object.fromEntries(Object.entries(STATE.PBP_BY_GAME).filter(([id]) => eligible.has(id)));
  const ftnByGame = Object.fromEntries(Object.entries(STATE.FTN_BY_GAME).filter(([id]) => eligible.has(id)));
  const manifestPath = path.join(__dirname, 'data', 'manifest.json');
  let sourceManifest = null;
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    sourceManifest = {
      season: manifest.season ?? null, finishedAt: manifest.finishedAt ?? null,
      ok: manifest.ok === true,
      sources: Object.fromEntries(Object.entries(manifest.sources || {}).map(([name, source]) => [name, {
        fetchedAt: source.fetchedAt ?? null, rows: source.rows ?? null, bytes: source.bytes ?? null, url: source.url ?? null,
        dataPeriod: source.dataPeriod ?? null, contentSha256: source.contentSha256 ?? null,
        upstreamAvailableAt: source.upstreamAvailableAt ?? null, upstreamEvidence: source.upstreamEvidence ?? null,
        resolvedUrl: source.resolvedUrl ?? null,
      }])),
    };
  } catch (_) {}
  const sourceCutoff = G.modelSourceCutoff(sourceManifest, targetGame.kickoff_iso);
  built.study.pregameCutoff.modelVersion = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || null;
  built.study.pregameCutoff.sourceManifest = sourceManifest;
  built.study.pregameCutoff.sourceAsOfKickoff = sourceCutoff.sourceAsOfKickoff;
  built.study.pregameCutoff.postKickoffOrUnverifiedSources = sourceCutoff.postKickoffOrUnverifiedSources;
  built.study.pregameCutoff.sourceEvidenceByName = sourceCutoff.sourceEvidenceByName;
  const tdContext = built.study.tdDefense ? {
    tdDefense: built.study.tdDefense, teamTendency: built.study.teamTendency,
    redZone: built.study.redZone, leagueAvg: built.study.leagueAvg,
  } : null;
  return { ...built, pbpByGame, ftnByGame, tdContext };
}

function groupByGame(rows, key = 'game_id') {
  const out = {};
  for (const r of rows) { if (!out[r[key]]) out[r[key]] = []; out[r[key]].push(r); }
  return out;
}

async function boot() {
  console.log('Loading data...');
  const raw = loadData();
  let bootManifest = null;
  try { bootManifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'manifest.json'), 'utf8')); } catch (_) {}
  if (!bootManifest || bootManifest.ok !== true) throw new Error('Validated source manifest is missing or unsuccessful; refusing to treat local files as freshly fetched.');
  for (const name of ['stats_player','pbp','snap_counts','injuries','weekly_rosters','depth_charts','schedules','ftn_charting','players']) {
    const source = bootManifest.sources?.[name];
    if (!source?.fetchedAt || !fs.existsSync(path.join(__dirname, 'data', name + '.json'))) {
      throw new Error(`Source ${name} is missing a validated file or source fetch timestamp.`);
    }
    G.markFetched(name, source.fetchedAt);
  }

  let scoreboard;
  const resp = await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard', { signal: AbortSignal.timeout(15000) });
  if (!resp.ok) throw new Error(`ESPN scoreboard HTTP ${resp.status}`);
  scoreboard = await resp.json();
  if (!Array.isArray(scoreboard.events) || !scoreboard.events.length) throw new Error('ESPN scoreboard returned no events; refusing to guess the current week.');
  STATE.scoreboard = scoreboard;
  const det = G.detectNextWeek(scoreboard);
  if (!det.week) throw new Error(`Unable to determine current NFL week from ESPN (${det.state || 'unknown state'}).`);
  STATE.CURRENT_WEEK = det.week;
  console.log(`Current week: ${STATE.CURRENT_WEEK} (${det.state})`);

  const upcoming = (scoreboard.events || []).map(ev => ({ kickoff: G.kickoffFromEvent(ev) })).filter(x => x.kickoff && new Date(x.kickoff) > new Date()).sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff));
  const firstKickoff = upcoming[0]?.kickoff || new Date().toISOString();

  const normalized = N.loadAll({ stats_player: raw.stats_player, pbp: raw.pbp, snap_counts: raw.snap_counts, schedules: raw.schedules, weekly_rosters: raw.weekly_rosters, depth_charts: [], players: raw.players, week: STATE.CURRENT_WEEK, kickoffIso: firstKickoff });

  STATE.STATS = normalized.stats_player;
  STATE.PBP = normalized.pbp;
  const snapIdentityStatus = {};
  for (const row of normalized.snap_counts) {
    const status = row.identity_match_status || 'unclassified';
    snapIdentityStatus[status] = (snapIdentityStatus[status] || 0) + 1;
  }
  const snapTotal = normalized.snap_counts.length;
  const snapMatched = normalized.snap_counts.filter(row => Boolean(row.gsis_id)).length;
  STATE.SNAP_IDENTITY_AUDIT = {
    total: snapTotal, matched: snapMatched, unmatched: snapTotal - snapMatched,
    matchRate: snapTotal ? +(snapMatched / snapTotal).toFixed(4) : null,
    byStatus: snapIdentityStatus,
  };
  console.log(`Snap identity crosswalk: ${snapMatched}/${snapTotal} matched (${STATE.SNAP_IDENTITY_AUDIT.matchRate ?? 'n/a'})`);
  STATE.SNAPS = normalized.snap_counts;
  STATE.INJURIES = raw.injuries;
  STATE.ESPN_INJURIES = raw.espn_injuries;
  STATE.ROSTERS = normalized.weekly_rosters;
  STATE.SCHEDULE_BY_GAME = {};
  for (const g of normalized.schedules) STATE.SCHEDULE_BY_GAME[g.game_id] = g;
  STATE.PBP_BY_GAME = groupByGame(normalized.pbp);
  STATE.FTN_BY_GAME = groupByGame(raw.ftn_charting);
  STATE.SNAPS_BY_GAME = groupByGame(normalized.snap_counts);
  STATE.WEEKLY_ROSTER_BY_GAME = N.normalizeRostersForGames({
    rosters: normalized.weekly_rosters,
    depthCharts: raw.depth_charts,
    schedules: normalized.schedules,
  });
  STATE.PLAYERS_INDEX = G.buildPlayerIndex(raw.players);
  for (const p of raw.players) if (p.gsis_id) STATE.PLAYERS_BY_GSIS[p.gsis_id] = p;
  STATE.PLAYERS_POS = {};
  for (const r of normalized.weekly_rosters) if (r.gsis_id && r.position) STATE.PLAYERS_POS[r.gsis_id] = r.position;

  console.log('Building study...');
  const cutoff = STATE.CURRENT_WEEK >= 11 && STATE.CURRENT_WEEK <= 14 ? 10 : Math.max(0, STATE.CURRENT_WEEK - 1);
  STATE.STUDY = S.buildStudy({ stats: STATE.STATS, snapsByGame: STATE.SNAPS_BY_GAME, scheduleByGame: STATE.SCHEDULE_BY_GAME, currentWeek: STATE.CURRENT_WEEK, cutoffWeek: cutoff, pbp: STATE.PBP, playersPos: STATE.PLAYERS_POS });
  if (IS_SERVERLESS) {
    try { fs.mkdirSync('/tmp/gridiron-edge', { recursive: true }); fs.writeFileSync('/tmp/gridiron-edge/study.json', JSON.stringify(STATE.STUDY)); }
    catch (e) { console.warn('Study cache unavailable:', e.message); }
  } else S.saveStudy(STATE.STUDY);
  STATE.PROP_TRUST = STATE.STUDY.propTrust || {};
  console.log(`Study: ${Object.keys(STATE.STUDY.players).length} players`);

  if (STATE.CURRENT_WEEK >= 4) { console.log('Building picks...'); await buildPicksForWeek(STATE.CURRENT_WEEK); }

  if (!IS_SERVERLESS) {
    try { A.armAll(buildAutomationCtx()); console.log('Automation armed.'); }
    catch (e) { console.error('Automation failed:', e.message); }
  } else {
    console.log('Serverless mode: background timers disabled; use scheduled refresh jobs outside the request handler.');
  }
}


function buildAutomationCtx() {
  return {
    fetchScoreboard: async () => (await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard')).json(),
    refreshFiles: async () => { throw new Error('Runtime data refresh is unavailable in this server context; use the validated scheduled refresh workflow.'); },
    refreshInjuryFiles: async () => { throw new Error('Runtime injury refresh is unavailable in this server context; current pregame status cannot be verified here.'); },
    scheduleByGame: STATE.SCHEDULE_BY_GAME,
    rowsByGame: STATE.WEEKLY_ROSTER_BY_GAME,
    statsByGame: groupByGame(STATE.STATS),
    snapsByGame: STATE.SNAPS_BY_GAME,
    rosterHistory: STATE.ROSTERS,
    injuriesRows: STATE.INJURIES,
    espnInjuriesFeed: STATE.ESPN_INJURIES,
    rosterRows: STATE.ROSTERS,
    playersIndex: STATE.PLAYERS_INDEX,
    propTrust: STATE.PROP_TRUST,
    study: STATE.STUDY,
    picksByGame: STATE.PICKS_BY_GAME,
    tavilySearch: async () => [],
    currentWeek: STATE.CURRENT_WEEK,
    tdContext: STATE.STUDY.tdDefense ? { tdDefense: STATE.STUDY.tdDefense, teamTendency: STATE.STUDY.teamTendency, redZone: STATE.STUDY.redZone, leagueAvg: STATE.STUDY.leagueAvg } : null,
    pbpByGame: STATE.PBP_BY_GAME,
    ftnByGame: STATE.FTN_BY_GAME,
    playersByGsis: STATE.PLAYERS_BY_GSIS,
    contextForGame: targetContextForGame,
    buildMatchup: (pick, gameId, context = {}) => {
      const cutoff = context.study?.pregameCutoff;
      if (!cutoff || String(cutoff.targetGameId) !== String(gameId) ||
          Date.parse(cutoff.targetKickoffIso || '') !== Date.parse(STATE.SCHEDULE_BY_GAME[gameId]?.kickoff_iso || '')) {
        throw new Error(`Refusing to build matchup without exact target context for ${gameId}.`);
      }
      return M.buildMatchup({ study: context.study, pick, gameId,
        pbpByGame: context.pbpByGame || {}, ftnByGame: context.ftnByGame || {},
        players: STATE.PLAYERS_BY_GSIS });
    },
  };
}

async function buildPicksForWeek(week) {
  const games = Object.values(STATE.SCHEDULE_BY_GAME).filter(g => g.week === week);
  const weights = (() => { try { return require('./tune').loadWeights(); } catch (e) { return null; } })() || require('./tuning').DEFAULT_WEIGHTS;

  const statWeekCounts = STATE.STATS.reduce((out, r) => { const w = Number(r.week); out[w] = (out[w] || 0) + 1; return out; }, {});
  const diagnostics = { week, games: games.length, statRows: STATE.STATS.length, statWeekCounts,
    rosterRows: Object.values(STATE.WEEKLY_ROSTER_BY_GAME).reduce((n, rows) => n + rows.length, 0),
    studyPlayers: Object.keys(STATE.STUDY.players).length,
    studyGames: Object.values(STATE.STUDY.players).reduce((out, p) => { const n = p.nGames || 0; out[n] = (out[n] || 0) + 1; return out; }, {}) };
  const rejectionCounts = {};
  const statsByGame = groupByGame(STATE.STATS);
  const universeDiagnostics = { sourceRosterRecords: 0, offensiveBettingResearchPlayers: 0,
    startingQuarterbacks: 0, offensiveSkillPlayers: 0, defensiveSackMarketWatch: 0, startingKickerMarketWatch: 0 };
  let rosterTotal = 0, eligibleTotal = 0, candidatesWithStudy = 0, verificationHoldTotal = 0;
  for (const g of games) {
    const sourceRoster = (STATE.WEEKLY_ROSTER_BY_GAME[g.game_id] || []).filter(r => !isExcludedPlayer(r));
    const eligible = [];
    const PlayerAudit = require('./player-audit');
    let targetContext;
    try { targetContext = targetContextForGame(g.game_id); }
    catch (error) {
      rejectionCounts.pregame_cutoff_unavailable = (rejectionCounts.pregame_cutoff_unavailable || 0) + 1;
      console.warn(`Skipping ${g.game_id}: pregame cutoff unavailable — ${error.message}`);
      continue;
    }
    const gameStudy = targetContext.study;
    const universe = buildPregameBettingUniverse({ roster: sourceRoster,
      snapsByGame: targetContext.snapsByGame, scheduleByGame: STATE.SCHEDULE_BY_GAME,
      statsByGame, kickoffIso: g.kickoff_iso, excludePlayer: isExcludedPlayer,
      availabilityForPlayer: player => G.reconcileInjury({ injuriesRows: STATE.INJURIES,
        rosterRows: STATE.ROSTERS, gsisId: player.gsis_id, week, kickoffIso: g.kickoff_iso }) });
    const roster = universe.players;
    for (const key of Object.keys(universeDiagnostics)) universeDiagnostics[key] += universe.summary[key] || 0;
    if (gameStudy?.pregameCutoff?.sourceAsOfKickoff !== true) {
      rejectionCounts.source_snapshot_not_pregame = (rejectionCounts.source_snapshot_not_pregame || 0) + 1;
      console.warn(`Skipping ${g.game_id}: one or more model sources were fetched at or after kickoff.`);
      continue;
    }
    const audits = PlayerAudit.auditGameRoster({ roster, study: gameStudy, snapsByGame: targetContext.snapsByGame,
      rosterHistory: STATE.ROSTERS, injuriesRows: STATE.INJURIES, rosterRows: STATE.ROSTERS, scheduleByGame: STATE.SCHEDULE_BY_GAME,
      week, kickoffIso: g.kickoff_iso, espnInjuriesFeed: STATE.ESPN_INJURIES, playersByGsis: STATE.PLAYERS_BY_GSIS });
    // Search only the highest-opportunity flagged players, with a strict free
    // per-game/monthly query budget. Search hits remain review-required until
    // their content is checked against official roster/injury/snap evidence.
    const NewsSearch = require('./player-news-search');
    const searchQueue = audits.filter(a => a.needsIndividualReview && !a.hardOut)
      .sort((a, b) => PlayerAudit.verificationPriority(b) - PlayerAudit.verificationPriority(a) || (b.recentSnapShare ?? -1) - (a.recentSnapShare ?? -1) || b.gamesInStudy - a.gamesInStudy).slice(0, 6);
    for (const audit of searchQueue) {
      audit.search = await NewsSearch.searchPlayerNews({ audit, gameId: g.game_id, kickoffIso: g.kickoff_iso });
      audit.externalSearchStatus = audit.search.status;
    }
    const GameDayAvailability = require('./game-day-availability');
    const gameDayAvailability = await GameDayAvailability.resolveGameDayAvailability({
      game: g, week, audits, rosterRows: STATE.ROSTERS, kickoffIso: g.kickoff_iso,
    });
    if (gameDayAvailability.searched) console.log('GAME_DAY_AVAILABILITY ' + JSON.stringify({
      gameId: g.game_id, ...gameDayAvailability,
    }));
    STATE.PLAYER_AUDITS_BY_GAME[g.game_id] = audits;
    const auditById = new Map(audits.map(a => [a.gsis_id, a]));
    rosterTotal += roster.length;
    for (const r of roster) {
      const audit = auditById.get(String(r.gsis_id));
      const inj = audit?.injury || G.reconcileInjury({ injuriesRows: STATE.INJURIES, rosterRows: STATE.ROSTERS, gsisId: r.gsis_id, week, kickoffIso: g.kickoff_iso });
      const sp = gameStudy.players[r.gsis_id];
      const el = G.eligible({ injury: inj, team: r.team, week });
      if (el.ok && audit && !audit.reviewRequired && !audit.hardOut) {
        eligible.push({ ...r, injury: inj, playerAudit: audit }); eligibleTotal++; if (sp) candidatesWithStudy++;
      } else {
        const reason = !el.ok ? el.reason : (audit?.status || 'player_audit_missing');
        rejectionCounts[reason] = (rejectionCounts[reason] || 0) + 1;
        if (audit?.reviewRequired) verificationHoldTotal++;
      }
    }
    if (!eligible.length) continue;
    const pick = P.pickGame({ gameId: g.game_id, study: gameStudy, propTrust: STATE.PROP_TRUST, eligiblePlayers: eligible, weights, gameCtx: { roof: g.roof, spread: g.spread_line, homeTeam: g.home_team, awayTeam: g.away_team }, tdContext: targetContext.tdContext, pbpByGame: targetContext.pbpByGame, ftnByGame: targetContext.ftnByGame, playersByGsis: STATE.PLAYERS_BY_GSIS });
    if (pick) {
      pick.week = week;
      pick.gameId = g.game_id;
      pick.pregameCutoff = gameStudy.pregameCutoff;
      pick.opponentTeam = pick.player.team === g.home_team ? g.away_team : g.home_team;
      STATE.PICKS_BY_GAME[g.game_id] = pick;
      STATE.PROPS_BY_GAME[g.game_id] = (pick.candidateProps || [pick]).map(candidate => ({ ...candidate, week, gameId: g.game_id, pregameCutoff: gameStudy.pregameCutoff, opponentTeam: candidate.player.team === g.home_team ? g.away_team : g.home_team }));
    }
  }
  diagnostics.rosterForWeekGames = rosterTotal;
  diagnostics.bettingUniverse = universeDiagnostics;
  diagnostics.eligiblePlayers = eligibleTotal;
  diagnostics.eligibleWithStudy = candidatesWithStudy;
  diagnostics.rejectionCounts = rejectionCounts;
  diagnostics.verificationHoldTotal = verificationHoldTotal;
  console.log('PICK_DIAGNOSTICS ' + JSON.stringify(diagnostics));
  console.log(`Built ${Object.keys(STATE.PICKS_BY_GAME).length} picks for week ${week}`);
}

app.get('/api/state', (req, res) => { const runs = A.getLastRuns(); res.json({ currentWeek: STATE.CURRENT_WEEK, phase: phaseFor(STATE.CURRENT_WEEK, runs.frozenCount), lastDaily: runs.daily, frozenCount: runs.frozenCount, missedCount: runs.missedCount }); });

app.get('/api/picks/:week', (req, res) => {
  const week = Number(req.params.week);
  const cards = [];
  for (const g of Object.values(STATE.SCHEDULE_BY_GAME).filter(x => x.week === week)) {
    const rawPick = A.frozenPick(g.game_id) || STATE.PICKS_BY_GAME[g.game_id];
    const pick = pregamePickView(rawPick);
    if (!pick) continue;
    cards.push({ gameId: g.game_id, matchup: `${g.away_team} @ ${g.home_team}`, kickoff: g.kickoff_iso, frozen: Boolean(A.frozenPick(g.game_id)), pick });
  }
  res.json({ week, picks: cards });
});

app.get('/api/props/:week', (req, res) => {
  const week = Number(req.params.week);
  const games = Object.values(STATE.SCHEDULE_BY_GAME).filter(g => Number(g.week) === week);
  const props = games.flatMap(g => (STATE.PROPS_BY_GAME[g.game_id] || []).map(cleanActiveCandidate).filter(Boolean).map(p => ({
    gameId: g.game_id, matchup: `${g.away_team} @ ${g.home_team}`, kickoff: g.kickoff_iso, ...p,
  })));
  res.json({ week, total: props.length, props });
});

app.get('/api/games/:week', (req, res) => {
  const week = Number(req.params.week);
  const games = Object.values(STATE.SCHEDULE_BY_GAME).filter(x => x.week === week).map(g => {
    const best = activePick(A.frozenPick(g.game_id) || STATE.PICKS_BY_GAME[g.game_id]);
    return {
      gameId: g.game_id, away: g.away_team, home: g.home_team, kickoff: g.kickoff_iso, roof: g.roof, spread: g.spread_line,
      lineups: { away: buildLineup(g.game_id, g.away_team, week), home: buildLineup(g.game_id, g.home_team, week) },
      espnInjuries: Date.parse(g.kickoff_iso || '') > Date.now() && STATE.ESPN_INJURIES ? {
        source: STATE.ESPN_INJURIES.source, feedTimestamp: STATE.ESPN_INJURIES.feedTimestamp,
        fetchedAt: STATE.ESPN_INJURIES.fetchedAt,
        away: (STATE.ESPN_INJURIES.teams || []).find(t => t.abbreviation === g.away_team) || null,
        home: (STATE.ESPN_INJURIES.teams || []).find(t => t.abbreviation === g.home_team) || null,
      } : null,
      bestPick: best ? { player: best.player, prop: best.prop, chance: best.chance } : null,
    };
  });
  res.json({ week, games });
});

function buildLineup(gameId, team, week) {
  const game = STATE.SCHEDULE_BY_GAME[gameId];
  if (!game) throw new Error(`Unknown game ${gameId}`);
  const context = targetContextForGame(gameId);
  const roster = (STATE.WEEKLY_ROSTER_BY_GAME[gameId] || []).filter(r => r.team === team && !isExcludedPlayer(r));
  const RoleDiscovery = require('./role-discovery');
  const injuriesByPlayer = Object.fromEntries(roster.map(r => [String(r.gsis_id),
    G.reconcileInjury({ injuriesRows: STATE.INJURIES, rosterRows: STATE.ROSTERS,
      gsisId: r.gsis_id, week, kickoffIso: game.kickoff_iso })]));
  const roleWatchlist = RoleDiscovery.discoverRoleOpportunities({
    roster, studyPlayers: context.study.players, snapsByGame: context.snapsByGame,
    scheduleByGame: context.scheduleByGame, injuriesByPlayer, kickoffIso: game.kickoff_iso,
  });
  const roleById = new Map(roleWatchlist.map(row => [row.gsis_id, row]));
  return roster.map(r => {
    const historicalSnaps = Object.entries(context.snapsByGame || {}).flatMap(([priorGameId, rows]) =>
      (rows || []).filter(s => String(s.gsis_id || s.player_id || '') === String(r.gsis_id))
        .map(s => ({ ...s, _gameId: priorGameId })))
      .sort((a, b) => Date.parse(context.scheduleByGame[a._gameId]?.kickoff_iso || '') -
        Date.parse(context.scheduleByGame[b._gameId]?.kickoff_iso || ''));
    const latestSnap = historicalSnaps[historicalSnaps.length - 1] || null;
    const inj = G.reconcileInjury({ injuriesRows: STATE.INJURIES, rosterRows: STATE.ROSTERS,
      gsisId: r.gsis_id, week, kickoffIso: game.kickoff_iso });
    const sp = context.study.players[r.gsis_id];
    return { gsis_id: r.gsis_id, name: r.full_name || r.gsis_id, position: r.position,
      depthRank: r.depth_rank, snapShare: latestSnap?.snap_share ?? null,
      injury: { label: inj.label, playable: inj.playable, status: inj.status },
      espnInjury: require('./espn-injuries').findPlayerInjury({ feed: STATE.ESPN_INJURIES, team,
        name: r.full_name || r.gsis_id, espnId: STATE.PLAYERS_BY_GSIS[String(r.gsis_id)]?.espn_id,
        kickoffIso: game.kickoff_iso }),
      evidenceMode: context.study.pregameCutoff.sourceAsOfKickoff ? 'verified_pregame_source_snapshot' : 'retrospective_reconstruction',
      nGames: sp?.nGames || 0,
      roleDiscovery: roleById.get(String(r.gsis_id)) || null };
  });
}

app.get('/api/results/:week', (req, res) => {
  const week = Number(req.params.week);
  const results = [];
  for (const g of Object.values(STATE.SCHEDULE_BY_GAME).filter(x => x.week === week)) {
    const pick = A.frozenPick(g.game_id);
    const grade = A.gradeForGame(g.game_id);
    if (!pick || !grade) continue;
    results.push({ gameId: g.game_id, matchup: `${g.away_team} @ ${g.home_team}`,
      pick: { player: pick.player, prop: pick.prop, usualNumber: pick.usualNumber,
        projection: pick.projection, actual: grade.actual, hit: grade.hit, missLabel: grade.missLabel,
        historicalSideRate: pick.recommendedSide === 'under' ? pick.chanceUnder : pick.chance } });
  }
  res.json({ week, results });
});

app.get('/api/results/all', (req, res) => {
  const out = [];
  for (const game of Object.values(STATE.SCHEDULE_BY_GAME)) {
    const pick = A.frozenPick(game.game_id), grade = A.gradeForGame(game.game_id);
    if (pick && grade) out.push({ week: pick.week, hit: grade.hit,
      historicalSideRate: pick.recommendedSide === 'under' ? pick.chanceUnder : pick.chance });
  }
  res.json(out);
});

app.get('/api/data', (req, res) => {
  const files = {};
  for (const f of ['stats_player','pbp','snap_counts','injuries','weekly_rosters','depth_charts','schedules','ftn_charting','players']) files[f] = G.freshness(f);
  const espnFetchedAt = STATE.ESPN_INJURIES?.fetchedAt || null;
  const espnFeedTimestamp = STATE.ESPN_INJURIES?.feedTimestamp || null;
  const espnFetchAge = espnFetchedAt ? (Date.now() - Date.parse(espnFetchedAt)) / 3600000 : Infinity;
  const espnSourceAge = espnFeedTimestamp ? (Date.now() - Date.parse(espnFeedTimestamp)) / 3600000 : Infinity;
  files.espn_injuries = { file: 'espn_injuries', fetchedAt: espnFetchedAt, feedTimestamp: espnFeedTimestamp,
    ageHours: Number.isFinite(espnFetchAge) ? +espnFetchAge.toFixed(1) : null,
    sourceAgeHours: Number.isFinite(espnSourceAge) ? +espnSourceAge.toFixed(1) : null,
    stale: !Number.isFinite(espnFetchAge) || !Number.isFinite(espnSourceAge) || espnFetchAge > 24 || espnSourceAge > 24, limit: 24 };
  res.json({ files, lastRun: A.getLastRuns().daily, snapIdentityAudit: STATE.SNAP_IDENTITY_AUDIT });
});

app.get('/api/automation', (req, res) => { res.json({ lastRuns: A.getLastRuns(), log: A.getLog(50), missed: A.getMissed() }); });
app.get('/api/audits/:week', (req, res) => {
  const week = Number(req.params.week);
  const games = Object.values(STATE.SCHEDULE_BY_GAME).filter(g => Number(g.week) === week);
  const audits = games.flatMap(g => (STATE.PLAYER_AUDITS_BY_GAME[g.game_id] || []).map(a => ({ gameId: g.game_id, matchup: `${g.away_team} @ ${g.home_team}`, ...a })));
  res.json({ week, total: audits.length, heldForVerification: audits.filter(a => a.reviewRequired).length,
    audits: audits.filter(a => a.reviewRequired || a.hardOut || a.flags.length) });
});

app.get('/api/matchup/:gameId/:gsisId', (req, res) => {
  const gameId = req.params.gameId, gsisId = req.params.gsisId;
  const pick = activePick(A.frozenPick(gameId) || STATE.PICKS_BY_GAME[gameId]);
  if (!pick || String(pick.player?.gsis_id) !== String(gsisId)) return res.status(404).json({ error: 'not found' });
  try {
    const frozen = A.frozenMatchup(gameId);
    if (isVerifiedFrozenMatchup(frozen) && String(frozen.pregameCutoff.targetGameId) === String(gameId)) return res.json(frozen);
    const context = targetContextForGame(gameId);
    const cutoff = context.study?.pregameCutoff;
    if (!cutoff || String(cutoff.targetGameId) !== String(gameId) || cutoff.sourceAsOfKickoff !== true ||
        Date.parse(cutoff.targetKickoffIso || '') !== Date.parse(STATE.SCHEDULE_BY_GAME[gameId]?.kickoff_iso || '')) {
      throw new Error('Exact target-game context is unavailable; refusing to rebuild matchup detail.');
    }
    return res.json(M.buildMatchup({ study: context.study, pick, gameId,
      pbpByGame: context.pbpByGame, ftnByGame: context.ftnByGame, players: STATE.PLAYERS_BY_GSIS }));
  } catch (e) { return res.status(503).json({ error: String(e) }); }
});

app.get('/api/player/:gameId/:gsisId', (req, res) => {
  try {
    const context = targetContextForGame(req.params.gameId);
    if (context.study?.pregameCutoff?.sourceAsOfKickoff !== true) {
      return res.status(409).json({ error: 'No verified pregame source snapshot exists for this historical game.' });
    }
    const sp = context.study.players[req.params.gsisId];
    if (!sp) return res.status(404).json({ error: 'not found' });
    const pick = pregamePickView(A.frozenPick(req.params.gameId) || STATE.PICKS_BY_GAME[req.params.gameId] || {});
    return res.json({ gsis_id: req.params.gsisId, position: sp.position, team: sp.team, nGames: sp.nGames,
      roleChange: sp.roleChange, pregameCutoff: context.study.pregameCutoff,
      props: M.buildAllProps({ player: { gsis_id: req.params.gsisId, position: sp.position }, sp, pick, study: context.study }) });
  } catch (e) { return res.status(503).json({ error: String(e) }); }
});

app.post('/api/slip/combine', (req, res) => { res.json(M.combineProbabilities(req.body.picks || [])); });

let bootPromise = null;
function initialize() {
  if (!bootPromise) bootPromise = boot().catch(err => { bootPromise = null; throw err; });
  return bootPromise;
}

if (require.main === module) {
  initialize().then(() => app.listen(process.env.PORT || 3000, () => console.log(`Gridiron Edge -> http://localhost:${process.env.PORT || 3000}`)))
    .catch(e => { console.error('boot failed:', e); process.exitCode = 1; });
}

module.exports = { app, initialize, STATE, targetContextForGame };
