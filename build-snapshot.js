'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { initialize, STATE, targetContextForGame } = require('./server');
const { selectPregameGames } = require('./study');
const G = require('./gaps');
const A = require('./automation');
const { phaseFor } = require('./phase');
const M = require('./matchup');
const WF = require('./walk-forward');
const { pregamePickView, isVerifiedFrozenMatchup } = require('./pregame-view');
const { buildPregameEvidence, buildSourceArchiveReference } = require('./pregame-evidence');
const RoleDiscovery = require('./role-discovery');
const { classifyGameStatus } = require('./game-lifecycle');
const ESPNInjuries = require('./espn-injuries');

const OUT = path.join(__dirname, 'snapshot');

// A target study is immutable during one snapshot build. Reuse it across both
// team lineups and matchup-detail generation instead of rebuilding it per player.
// Keep this cache build-scoped; never persist target contexts across refreshes.
const TARGET_CONTEXT_CACHE = new Map();
let SNAP_HISTORY_BY_PLAYER = new Map();
let PLAYER_STATS_GAMES_BY_PLAYER = new Map();
const ELIGIBLE_GAME_SET_CACHE = new Map();

function buildSnapHistoryIndex() {
  const byPlayer = new Map();
  const statsGamesByPlayer = new Map();
  for (const row of STATE.STATS || []) {
    if (!row?.gsis_id || !row?.game_id) continue;
    const playerId = String(row.gsis_id);
    if (!statsGamesByPlayer.has(playerId)) statsGamesByPlayer.set(playerId, new Set());
    statsGamesByPlayer.get(playerId).add(String(row.game_id));
  }
  for (const [gameId, rows] of Object.entries(STATE.SNAPS_BY_GAME || {})) {
    const seenPlayerGames = new Set();
    for (const snap of rows || []) {
      const playerId = String(snap.gsis_id || snap.player_id || '');
      if (!playerId) continue;
      const appearanceKey = `${playerId}|${gameId}`;
      if (seenPlayerGames.has(appearanceKey)) continue;
      seenPlayerGames.add(appearanceKey);
      if (!byPlayer.has(playerId)) byPlayer.set(playerId, []);
      byPlayer.get(playerId).push({ ...snap, _gameId: String(gameId) });
    }
  }
  for (const rows of byPlayer.values()) {
    rows.sort((a, b) => Date.parse(STATE.SCHEDULE_BY_GAME[a._gameId]?.kickoff_iso || '') -
      Date.parse(STATE.SCHEDULE_BY_GAME[b._gameId]?.kickoff_iso || ''));
  }
  SNAP_HISTORY_BY_PLAYER = byPlayer;
  PLAYER_STATS_GAMES_BY_PLAYER = statsGamesByPlayer;
}

function playerAppearanceCount(playerId, eligible, snaps) {
  const statsGames = PLAYER_STATS_GAMES_BY_PLAYER.get(String(playerId)) || new Set();
  const appearances = new Set([...statsGames].filter(gameId => eligible.has(gameId)));
  const numeric = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
  for (const snap of snaps) {
    if (!eligible.has(snap._gameId) || statsGames.has(snap._gameId)) continue;
    const position = String(snap.position || '').toUpperCase();
    if (!['QB','RB','WR','TE','FB','DL','LB','DB','K','P'].includes(position)) continue;
    const offensiveSnaps = numeric(snap.offense_snaps ?? snap.offensive_snaps);
    const offensiveShare = numeric(snap.offense_pct ?? snap.offense_snap_pct ?? snap.snap_share);
    const defensiveSnaps = numeric(snap.defense_snaps ?? snap.def_snaps);
    const specialTeamsSnaps = numeric(snap.st_snaps ?? snap.special_teams_snaps);
    const relevant = ['DL','LB','DB'].includes(position) ? defensiveSnaps > 0
      : ['K','P'].includes(position) ? specialTeamsSnaps > 0
        : offensiveSnaps > 0 || offensiveShare > 0;
    if (relevant) appearances.add(snap._gameId);
  }
  return appearances.size;
}

function eligibleGameSet(gameId) {
  if (ELIGIBLE_GAME_SET_CACHE.has(gameId)) return ELIGIBLE_GAME_SET_CACHE.get(gameId);
  const targetGame = STATE.SCHEDULE_BY_GAME[gameId];
  if (!targetGame) throw new Error(`Unknown game ${gameId}`);
  const selected = selectPregameGames({ targetGame, scheduleByGame: STATE.SCHEDULE_BY_GAME });
  const eligible = new Set(selected.eligibleGameIds);
  ELIGIBLE_GAME_SET_CACHE.set(gameId, eligible);
  return eligible;
}
function cachedTargetData(gameId) {
  if (TARGET_CONTEXT_CACHE.has(gameId)) return TARGET_CONTEXT_CACHE.get(gameId);
  const context = targetContextForGame(gameId);
  const snapsByPlayer = new Map();
  for (const [priorGameId, rows] of Object.entries(context.snapsByGame || {})) {
    for (const snap of rows || []) {
      const playerId = String(snap.gsis_id || snap.player_id || '');
      if (!playerId) continue;
      if (!snapsByPlayer.has(playerId)) snapsByPlayer.set(playerId, []);
      snapsByPlayer.get(playerId).push({ ...snap, _gameId: priorGameId });
    }
  }
  for (const rows of snapsByPlayer.values()) {
    rows.sort((a, b) => Date.parse(context.scheduleByGame[a._gameId]?.kickoff_iso || '') -
      Date.parse(context.scheduleByGame[b._gameId]?.kickoff_iso || ''));
  }
  const value = { context, snapsByPlayer };
  TARGET_CONTEXT_CACHE.set(gameId, value);
  return value;
}
function write(rel, value) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}
function lineup(gameId, team, week, sourceManifest) {
  const game = STATE.SCHEDULE_BY_GAME[gameId];
  if (!game) throw new Error(`Unknown game ${gameId}`);
  // Lineup cards need only the latest eligible snap row, not a full rebuilt study.
  // Use the same strict pregame schedule cutoff as buildTargetGameStudy.
  const eligible = eligibleGameSet(gameId);
  const roster = (STATE.WEEKLY_ROSTER_BY_GAME[gameId] || []).filter(r => r.team === team);
  // The current-week production snapshot is the live Games view. Build role
  // signals against this exact target game's pregame context; do not use the
  // season-global study or leak later games into a player's recent role trend.
  let roleById = new Map();
  if (Number(week) === Number(STATE.CURRENT_WEEK)) {
    const targetContext = cachedTargetData(gameId).context;
    const injuriesByPlayer = Object.fromEntries(roster.map(r => [String(r.gsis_id),
      G.reconcileInjury({ injuriesRows: STATE.INJURIES, rosterRows: STATE.ROSTERS,
        gsisId: r.gsis_id, week, kickoffIso: game.kickoff_iso })]));
    const roleWatchlist = RoleDiscovery.discoverRoleOpportunities({
      roster, studyPlayers: targetContext.study.players,
      snapsByGame: targetContext.snapsByGame, scheduleByGame: targetContext.scheduleByGame,
      injuriesByPlayer, kickoffIso: game.kickoff_iso,
    });
    roleById = new Map(roleWatchlist.map(row => [String(row.gsis_id), row]));
  }
  return roster.map(r => {
    const historicalSnaps = (SNAP_HISTORY_BY_PLAYER.get(String(r.gsis_id)) || [])
      .filter(s => eligible.has(s._gameId));
    const latestSnap = historicalSnaps[historicalSnaps.length - 1] || null;
    const inj = G.reconcileInjury({ injuriesRows: STATE.INJURIES, rosterRows: STATE.ROSTERS,
      gsisId: r.gsis_id, week, kickoffIso: game.kickoff_iso });
    const nGames = playerAppearanceCount(r.gsis_id, eligible, historicalSnaps);
    return { gsis_id: r.gsis_id, name: r.full_name || r.gsis_id, position: r.position,
      depthRank: r.depth_rank, snapShare: latestSnap?.snap_share ?? null,
      injury: { label: inj.label, playable: inj.playable, status: inj.status },
      evidenceMode: G.modelSourceCutoff(sourceManifest, game.kickoff_iso).sourceAsOfKickoff ? 'verified_pregame_source_snapshot' : 'retrospective_reconstruction',
      nGames, roleDiscovery: roleById.get(String(r.gsis_id)) || null };
  });
}

function picksForWeek(week) {
  const picks = [];
  for (const g of Object.values(STATE.SCHEDULE_BY_GAME).filter(x => Number(x.week) === week)) {
    const pick = A.frozenPick(g.game_id) || STATE.PICKS_BY_GAME[g.game_id];
    if (pick) { const lifecycle = classifyGameStatus(g, { scoreboard: STATE.scoreboard }); picks.push({ gameId: g.game_id, matchup: `${g.away_team} @ ${g.home_team}`, kickoff: g.kickoff_iso, frozen: Boolean(A.frozenPick(g.game_id)), gameStatus: lifecycle.status, gameStatusLabel: lifecycle.label, statusSource: lifecycle.source, pick: pregamePickView(pick), finalAvailability: A.finalAvailabilityForGame(g.game_id) }); }
  }
  return { week, picks };
}
function propsForWeek(week) {
  const games = Object.values(STATE.SCHEDULE_BY_GAME).filter(g => Number(g.week) === week);
  const props = games.flatMap(g => (STATE.PROPS_BY_GAME[g.game_id] || []).map(p => ({
    gameId: g.game_id, matchup: `${g.away_team} @ ${g.home_team}`, kickoff: g.kickoff_iso, ...p,
  })));
  return { week, total: props.length, props };
}
function gamesForWeek(week, sourceManifest) {
  const games = Object.values(STATE.SCHEDULE_BY_GAME).filter(x => Number(x.week) === week).map(g => {
    const lifecycle = classifyGameStatus(g, { scoreboard: STATE.scoreboard });
    return {
    gameId: g.game_id, away: g.away_team, home: g.home_team, kickoff: g.kickoff_iso, gameStatus: lifecycle.status, gameStatusLabel: lifecycle.label, statusSource: lifecycle.source, roof: g.roof, spread: g.spread_line,
    lineups: { away: lineup(g.game_id, g.away_team, week, sourceManifest), home: lineup(g.game_id, g.home_team, week, sourceManifest) },
    bestPick: (A.frozenPick(g.game_id) || STATE.PICKS_BY_GAME[g.game_id]) ? { player: (A.frozenPick(g.game_id) || STATE.PICKS_BY_GAME[g.game_id]).player, prop: (A.frozenPick(g.game_id) || STATE.PICKS_BY_GAME[g.game_id]).prop, chance: (A.frozenPick(g.game_id) || STATE.PICKS_BY_GAME[g.game_id]).chance, finalAvailability: A.finalAvailabilityForGame(g.game_id) } : null
  };
  });
  return { week, games };
}
function resultsForWeek(week) {
  const results = [];
  for (const g of Object.values(STATE.SCHEDULE_BY_GAME).filter(x => Number(x.week) === week)) {
    const pick = A.frozenPick(g.game_id), grade = A.gradeForGame(g.game_id);
    if (!pick || !grade) continue;
    results.push({ gameId: g.game_id, matchup: `${g.away_team} @ ${g.home_team}`,
      pick: { player: pick.player, prop: pick.prop, usualNumber: pick.usualNumber, projection: pick.projection,
        actual: grade.actual, hit: grade.hit, missLabel: grade.missLabel,
        historicalSideRate: pick.recommendedSide === 'under' ? pick.chanceUnder : pick.chance } });
  }
  return { week, results };
}
async function main() {
  await initialize();
  if (!STATE.CURRENT_WEEK || !Object.keys(STATE.SCHEDULE_BY_GAME).length) throw new Error('Normalized schedule is empty or current week is unknown.');
  if (STATE.STATS.length < 1000 || Object.keys(STATE.STUDY?.players || {}).length < 100) throw new Error(`Normalized player data looks incomplete (stats=${STATE.STATS.length}, players=${Object.keys(STATE.STUDY?.players || {}).length}).`);
  const sourceManifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'manifest.json'), 'utf8'));
  buildSnapHistoryIndex();
  if (!sourceManifest.ok) throw new Error('Source manifest is not marked successful; refusing to publish.');
  const requiredSources = ['stats_player','pbp','snap_counts','schedules','weekly_rosters','depth_charts','injuries','ftn_charting','players'];
  for (const name of requiredSources) if (!sourceManifest.sources?.[name]) throw new Error(`Source manifest is missing ${name}.`);
  const sourceArchiveRef = await buildSourceArchiveReference({
    file: path.join('/tmp/gridiron-edge', 'pregame-source.tar.gz'), sourceManifest,
  });
  const allPicks = { ...STATE.PICKS_BY_GAME };
  for (const gameId of Object.keys(STATE.SCHEDULE_BY_GAME)) {
    const frozen = A.frozenPick(gameId);
    if (frozen) allPicks[gameId] = frozen;
  }
  const ctx = {
    fetchScoreboard: async () => {
      try {
        const response = await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard', {
          signal: AbortSignal.timeout(12000),
        });
        if (!response.ok) throw new Error(`ESPN scoreboard HTTP ${response.status}`);
        return await response.json();
      } catch (error) {
        console.warn('ESPN scoreboard unavailable; skipping live grading for this refresh:', error.message);
        return { events: [] };
      }
    },
    refreshFiles: async () => {
      if (sourceManifest.ok !== true) throw new Error('Full source refresh is not validated.');
      return sourceManifest.sources || {};
    },
    refreshInjuryFiles: async (options = {}) => {
      const source = sourceManifest.sources?.injuries;
      if (sourceManifest.ok !== true || !source) throw new Error('Validated injury source is missing from the source manifest.');
      const rosterSource = sourceManifest.sources?.weekly_rosters;
      if (!rosterSource) throw new Error('Validated weekly-roster source is missing from the source manifest.');
      const targetWeek = Number(options.week);
      return { ok: true, validated: true, source: 'nflverse injuries', url: source.url,
        fetchedAt: source.fetchedAt, rows: source.rows, targetWeek,
        rosterSource: 'nflverse weekly_rosters', rosterUrl: rosterSource.url, rosterFetchedAt: rosterSource.fetchedAt,
        rosterRows: STATE.ROSTERS.filter(row => Number(row.week) === targetWeek && Number(row.season) === Number(sourceManifest.season)).length,
        targetTeams: [options.homeTeam, options.awayTeam],
        teamCoverage: Object.fromEntries([options.homeTeam, options.awayTeam].filter(Boolean).map(team => [
          String(team).toUpperCase(), STATE.ROSTERS.filter(row => Number(row.week) === targetWeek &&
            Number(row.season) === Number(sourceManifest.season) && String(row.team || '').toUpperCase() === String(team).toUpperCase()).length
        ])) };
    },
    scheduleByGame: STATE.SCHEDULE_BY_GAME,
    // Pregame freezes must use the exact target-specific eligible-game context,
    // never the global study shared by the current snapshot build.
    contextForGame: async gameId => cachedTargetData(gameId).context,
    requireEvidenceArchive: true,
    archivePregameEvidence: args => buildPregameEvidence({ ...args, sourceArchiveRef, outputDir: path.join('/tmp/gridiron-edge', 'pregame-evidence') }),
    rowsByGame: STATE.WEEKLY_ROSTER_BY_GAME,
    statsByGame: Object.values(STATE.STATS).reduce((out, row) => { (out[row.game_id] ||= []).push(row); return out; }, {}),
    snapsByGame: STATE.SNAPS_BY_GAME, rosterHistory: STATE.ROSTERS,
    injuriesRows: STATE.INJURIES, espnInjuriesFeed: STATE.ESPN_INJURIES,
    rosterRows: STATE.ROSTERS, playersIndex: STATE.PLAYERS_INDEX,
    propTrust: STATE.PROP_TRUST, study: STATE.STUDY, picksByGame: allPicks,
    currentWeek: STATE.CURRENT_WEEK,
    tdContext: STATE.STUDY.tdDefense ? { tdDefense: STATE.STUDY.tdDefense, teamTendency: STATE.STUDY.teamTendency, redZone: STATE.STUDY.redZone, leagueAvg: STATE.STUDY.leagueAvg } : null,
    pbpByGame: STATE.PBP_BY_GAME, ftnByGame: STATE.FTN_BY_GAME, playersByGsis: STATE.PLAYERS_BY_GSIS,
    adjudicateFinalAvailability: async ({ game, gameId, frozenEntry }) => {
      const pick = frozenEntry?.pick;
      if (!pick?.player?.gsis_id) throw new Error('Frozen prediction has no verified player identity for final availability adjudication.');
      const espnFeed = STATE.ESPN_INJURIES;
      const espnSource = sourceManifest.sources?.espn_injuries;
      if (!espnSource || espnSource.url !== ESPNInjuries.SOURCE_URL ||
          espnSource.url !== espnFeed?.sourceUrl ||
          String(espnSource.fetchedAt || '') !== String(espnFeed?.fetchedAt || '') ||
          String(espnSource.feedTimestamp || '') !== String(espnFeed?.feedTimestamp || '') ||
          Number(espnSource.teams) !== ESPNInjuries.TEAM_ABBREVIATIONS.length ||
          Number(espnSource.rows) !== Number(espnFeed?.injuryCount)) {
        throw new Error('Final availability ESPN feed does not match its independently recorded source-manifest identity and timestamps.');
      }
      const sourceRefresh = ESPNInjuries.validateFinalAvailabilityFeed(espnFeed, {
        targetWeek: Number(game.week), kickoffIso: game.kickoff_iso, now: Date.now(), maxAgeHours: 1,
      });
      sourceRefresh.manifest = { url: espnSource.url, fetchedAt: espnSource.fetchedAt,
        feedTimestamp: espnSource.feedTimestamp, teams: Number(espnSource.teams), rows: Number(espnSource.rows) };
      const context = cachedTargetData(gameId).context;
      const PlayerAudit = require('./player-audit');
      const GameDayAvailability = require('./game-day-availability');
      const FinalAvailabilitySource = require('./final-availability-source-contract');
      const player = pick.player;
      const audit = PlayerAudit.auditPlayer({ player, studyPlayer: context.study?.players?.[player.gsis_id],
        snapsByGame: context.snapsByGame || {}, rosterHistory: STATE.ROSTERS,
        scheduleByGame: STATE.SCHEDULE_BY_GAME, injuriesRows: STATE.INJURIES,
        rosterRows: STATE.ROSTERS, week: game.week, kickoffIso: game.kickoff_iso,
        depthRank: player.depth_rank, espnInjuriesFeed: espnFeed,
        playersByGsis: STATE.PLAYERS_BY_GSIS || {} });
      const espnDecision = FinalAvailabilitySource.validateEspnFinalAvailability({
        feed: espnFeed, manifestSource: espnSource,
        player: { ...player, name: player.full_name || player.name || audit.name,
          team: player.team || audit.team,
          espn_id: player.espn_id || STATE.PLAYERS_BY_GSIS?.[player.gsis_id]?.espn_id || null },
        game: { ...game, season: Number(game.season || sourceManifest.season) }, now: Date.now(),
      });
      const gameDayAvailability = await GameDayAvailability.resolveGameDayAvailability({
        game, week: game.week, audits: [audit], rosterRows: STATE.ROSTERS, kickoffIso: game.kickoff_iso,
      });
      const officialInactive = audit.gameDayAvailability?.status === 'out' &&
        audit.gameDayAvailability?.evidenceStatus === 'verified_official_inactive';
      const primaryReportStatus = String(audit.injury?.report || '').toLowerCase().replace(/[ _-]+/g, ' ').trim();
      const doubtfulHold = primaryReportStatus === 'doubtful' ||
        espnDecision.reason === 'espn_reports_doubtful_unresolved';
      const sourceConflict = audit.gameDayAvailability?.reason === 'source_conflict' ||
        (Array.isArray(audit.gameDayAvailability?.conflicts) && audit.gameDayAvailability.conflicts.length > 0);
      const confirmedPrimaryOut = audit.hardOut && !doubtfulHold && !sourceConflict;
      const status = officialInactive || (!sourceConflict && confirmedPrimaryOut) || espnDecision.status === 'out' ? 'out'
        : doubtfulHold || sourceConflict ? 'unknown'
        : espnDecision.status === 'questionable' ? 'questionable'
        : espnDecision.status === 'available' && audit.injury?.status === 'available' &&
          audit.injury?.playable === true && !audit.reviewRequired && !audit.hardOut ? 'available'
        : 'unknown';
      const eligible = status === 'available' && espnDecision.eligible === true &&
        audit.injury?.playable === true && !audit.reviewRequired && !audit.hardOut;
      const reason = officialInactive ? 'verified_official_nfl_inactive'
        : confirmedPrimaryOut ? 'existing_confirmed_out_hold'
        : sourceConflict ? 'conflicting_status_evidence_unresolved'
        : doubtfulHold ? 'doubtful_status_unresolved'
        : espnDecision.reason || (audit.reviewRequired ? 'existing_verification_hold'
          : status === 'available' ? 'fresh_espn_active_and_existing_holds_cleared' : 'unresolved_status');
      return { checkedAt: new Date().toISOString(), sourceRefresh,
        players: [{ gsisId: String(player.gsis_id), status, eligible, reason,
          espnDecision, existingInjuryAudit: audit.injury,
          existingReviewRequired: audit.reviewRequired, existingHardOut: audit.hardOut,
          officialInactive: audit.gameDayAvailability || null,
          gameDaySearch: gameDayAvailability }] };
    },
    buildMatchup: (pick, gameId, context = {}) => {
      const cutoff = context.study?.pregameCutoff;
      if (!cutoff || String(cutoff.targetGameId) !== String(gameId) ||
          Date.parse(cutoff.targetKickoffIso || '') !== Date.parse(STATE.SCHEDULE_BY_GAME[gameId]?.kickoff_iso || '')) {
        throw new Error(`Refusing to build frozen matchup snapshot without exact target context for ${gameId}.`);
      }
      return M.buildMatchup({ study: context.study, pick, gameId,
        pbpByGame: context.pbpByGame || {}, ftnByGame: context.ftnByGame || {},
        players: STATE.PLAYERS_BY_GSIS });
    }
  };
  // Grade completed games and persist frozen pre-kickoff picks in the durable Blob state.
  await A.runDaily(ctx);
  const freezeScan = {
    checkedAt: new Date().toISOString(),
    windowMinutes: G.KICKOFF_REFRESH_LEAD_MS / 60000,
    gamesInWindow: [],
    alreadyFrozen: [],
    attempts: [],
  };
  for (const game of Object.values(STATE.SCHEDULE_BY_GAME)) {
    const kickoff = new Date(game.kickoff_iso).getTime();
    const checkedAt = Date.now();
    const remainingMs = kickoff - checkedAt;
    if (G.shouldRunKickoffRefresh(game.kickoff_iso, checkedAt)) {
      freezeScan.gamesInWindow.push({ gameId: game.game_id, kickoffIso: game.kickoff_iso,
        minutesToKickoff: +(remainingMs / 60000).toFixed(1) });
      const wasFrozen = A.isFrozen(game.game_id);
      if (wasFrozen) freezeScan.alreadyFrozen.push(game.game_id);
      try {
        // The same scheduled scan that creates the initial freeze must revisit frozen
        // games in the final 30-minute window for separate availability adjudication.
        const run = await A.runPreKickoff(ctx, game.game_id);
        const frozenEntry = A.frozenEntry(game.game_id);
        freezeScan.attempts.push({ gameId: game.game_id, type: wasFrozen ? 'final-availability' : 'pre-kickoff-freeze',
          ok: run.ok === true, summary: run.summary, frozenAt: frozenEntry?.frozenAt || null,
          pickSaved: Boolean(frozenEntry?.pick),
          finalAvailabilityStatus: A.finalAvailabilityForGame(game.game_id)?.status || null });
        console.log('PREKICKOFF_FREEZE_ATTEMPT ' + JSON.stringify(freezeScan.attempts[freezeScan.attempts.length - 1]));
      } catch (error) {
        const failure = { gameId: game.game_id, type: wasFrozen ? 'final-availability' : 'pre-kickoff-freeze',
          ok: false, error: String(error) };
        freezeScan.attempts.push(failure);
        console.error('PREKICKOFF_FREEZE_ATTEMPT ' + JSON.stringify(failure));
        // Preserve the failed attempt and publish diagnostics. A failed freeze or
        // final availability check is never represented as a successful decision.
      }
    }
    const frozen = A.frozenPick(game.game_id);
    if (frozen) { allPicks[game.game_id] = frozen; STATE.PICKS_BY_GAME[game.game_id] = frozen; }
  }
  console.log('PREKICKOFF_FREEZE_SCAN ' + JSON.stringify(freezeScan));
  const freezeMonitoring = A.recordFreezeScan({ checkedAt: freezeScan.checkedAt,
    games: Object.values(STATE.SCHEDULE_BY_GAME), attempts: freezeScan.attempts });
  console.log('PREGAME_FREEZE_MONITORING ' + JSON.stringify(freezeMonitoring));
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const weeks = [...new Set(Object.values(STATE.SCHEDULE_BY_GAME).map(g => Number(g.week)).filter(Number.isFinite))].sort((a,b)=>a-b);
  for (const week of weeks) {
    write(`picks/${week}.json`, picksForWeek(week));
    write(`props/${week}.json`, propsForWeek(week));
    write(`games/${week}.json`, gamesForWeek(week, sourceManifest));
    write(`results/${week}.json`, resultsForWeek(week));
    const weekAudits = Object.entries(STATE.PLAYER_AUDITS_BY_GAME).filter(([gameId]) => Number(STATE.SCHEDULE_BY_GAME[gameId]?.week) === week)
      .flatMap(([gameId, audits]) => audits.map(a => ({ gameId, ...a })));
    write(`player-audits/${week}.json`, { week, total: weekAudits.length,
      heldForVerification: weekAudits.filter(a => a.reviewRequired).length, audits: weekAudits });
    const availabilityAudit = G.summarizeAvailabilityAudits(weekAudits);
    write(`availability-audits/${week}.json`, { week, ...availabilityAudit });
    console.log('AVAILABILITY_AUDIT ' + JSON.stringify({ week, total: availabilityAudit.total,
      byStatus: availabilityAudit.byStatus, unknownReasons: availabilityAudit.unknownReasons,
      byInjuryRecord: availabilityAudit.byInjuryRecord, byRosterRecord: availabilityAudit.byRosterRecord,
      byTeam: availabilityAudit.byTeam, byPosition: availabilityAudit.byPosition }));
  }
  const allResults = [];
  for (const game of Object.values(STATE.SCHEDULE_BY_GAME)) {
    const pick = A.frozenPick(game.game_id), grade = A.gradeForGame(game.game_id);
    if (pick && grade) allResults.push({ week: pick.week, hit: grade.hit,
      historicalSideRate: pick.recommendedSide === 'under' ? pick.chanceUnder : pick.chance });
  }
  write('results/all.json', allResults);
  const frozenEntriesByGame = {};
  for (const game of Object.values(STATE.SCHEDULE_BY_GAME)) {
    const entry = A.frozenEntry(game.game_id);
    if (entry) frozenEntriesByGame[game.game_id] = entry;
  }
  const walkForward = WF.evaluateFrozenPredictions({ scheduleByGame: STATE.SCHEDULE_BY_GAME,
    frozenEntriesByGame, statsByGame: ctx.statsByGame });
  write('walk-forward.json', walkForward);
  console.log('WALK_FORWARD_COVERAGE ' + JSON.stringify(walkForward.coverage));
  const automationStatus = A.getLastRuns();
  write('state.json', { currentWeek: STATE.CURRENT_WEEK, phase: phaseFor(STATE.CURRENT_WEEK, automationStatus.frozenCount),
    lastDaily: automationStatus.daily, frozenCount: automationStatus.frozenCount,
    missedCount: automationStatus.missedCount, generatedAt: new Date().toISOString() });
  const files = {};
  for (const f of ['stats_player','pbp','snap_counts','injuries','weekly_rosters','depth_charts','schedules','ftn_charting','players']) files[f] = G.freshness(f);
  write('data.json', { files, lastRun: A.getLastRuns().daily });
  write('automation.json', { lastRuns: A.getLastRuns(), log: A.getLog(50), missed: A.getMissed() });
  write('final-availability.json', { generatedAt: new Date().toISOString(), games: Object.fromEntries(Object.keys(STATE.SCHEDULE_BY_GAME).map(gameId => [gameId, A.finalAvailabilityForGame(gameId)]).filter(([, record]) => record)) });
  let matchupCount = 0;
  for (const [gameId, pick] of Object.entries(allPicks)) {
    try {
      // Use the saved pre-kickoff matchup snapshot for frozen historical picks.
      // Never rebuild a past matchup from current-season data (look-ahead leakage).
      let detail = A.frozenMatchup(gameId);
      if (!isVerifiedFrozenMatchup(detail) || String(detail.pregameCutoff.targetGameId) !== String(gameId)) {
        // A legacy frozen detail cannot be repaired from today's data: source
        // corrections may have arrived after the target kickoff. Only create a
        // new detail for an upcoming/current target whose sources are all pregame.
        if (detail || Number(pick.week) !== STATE.CURRENT_WEEK) continue;
        const targetContext = cachedTargetData(gameId).context;
        const cutoff = targetContext.study?.pregameCutoff;
        if (!cutoff || String(cutoff.targetGameId) !== String(gameId) ||
            cutoff.sourceAsOfKickoff !== true ||
            Date.parse(cutoff.targetKickoffIso || '') !== Date.parse(STATE.SCHEDULE_BY_GAME[gameId]?.kickoff_iso || '')) {
          throw new Error('Exact pregame source and target-game context is unavailable.');
        }
        detail = M.buildMatchup({ study: targetContext.study, pick, gameId,
          pbpByGame: targetContext.pbpByGame, ftnByGame: targetContext.ftnByGame,
          players: STATE.PLAYERS_BY_GSIS });
        if (detail) {
          detail.pregameCutoff = cutoff;
          detail.contextPolicy = 'target-specific-v2';
        }
      }
      if (!detail) continue;
      write(`matchups/${encodeURIComponent(gameId)}/${encodeURIComponent(pick.player.gsis_id)}.json`, detail);
      matchupCount++;
    } catch (e) { console.warn(`Matchup snapshot skipped ${gameId}: ${e.message}`); }
  }
  const manifest = { schemaVersion: 1, generatedAt: new Date().toISOString(), season: sourceManifest.season,
    currentWeek: STATE.CURRENT_WEEK, sourceManifest, weeks, counts: { games: Object.keys(STATE.SCHEDULE_BY_GAME).length,
      players: Object.keys(STATE.STUDY.players).length, picks: Object.keys(STATE.PICKS_BY_GAME).length,
      propCandidates: Object.values(STATE.PROPS_BY_GAME).reduce((n, rows) => n + rows.length, 0), matchups: matchupCount,
      walkForwardCandidates: walkForward.coverage.candidateRecords,
      walkForwardVerifiedGames: walkForward.coverage.verifiedPregameGames } };
  write('manifest.json', manifest);
  const bundle = {};
  const collect = (dir, prefix = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.posix.join(prefix, entry.name);
      if (entry.isDirectory()) collect(full, rel);
      else if (entry.name.endsWith('.json')) bundle[rel] = JSON.parse(fs.readFileSync(full, 'utf8'));
    }
  };
  collect(OUT);
  const packed = zlib.gzipSync(Buffer.from(JSON.stringify(bundle)), { level: 9 });
  if (packed.length > 100 * 1024 * 1024) throw new Error('Compressed snapshot exceeds the 100 MB function-read safety limit.');
  fs.writeFileSync(path.join(OUT, 'snapshot.json.gz'), packed);
  const currentPicks = picksForWeek(STATE.CURRENT_WEEK).picks;
  for (const item of currentPicks) {
    const p = item.pick;
    console.log('CURRENT_WEEK_PICK ' + JSON.stringify({
      matchup: item.matchup, player: p.player?.full_name || p.player?.name || p.player?.gsis_id,
      team: p.player?.team, position: p.player?.position, prop: p.prop,
      threshold: p.usualNumber, projection: p.projection,
      recommendedSide: p.recommendedSide, chanceOver: p.chanceOver ?? p.chance,
      chanceUnder: p.chanceUnder, bestSideChance: p.bestSideChance,
      label: p.label, last5: p.last5, last5Mean: p.last5Mean,
      seasonMean: p.seasonMean, n: p.n, trend: p.trend,
      topOver: p.topOver ? { player: p.topOver.player?.full_name || p.topOver.player?.name || p.topOver.player?.gsis_id, team: p.topOver.player?.team, prop: p.topOver.prop, line: p.topOver.usualNumber, side: p.topOver.recommendedSide, sideChance: p.topOver.chance, last5: p.topOver.last5, label: p.topOver.label } : null,
      topUnder: p.topUnder ? { player: p.topUnder.player?.full_name || p.topUnder.player?.name || p.topUnder.player?.gsis_id, team: p.topUnder.player?.team, prop: p.topUnder.prop, line: p.topUnder.usualNumber, side: p.topUnder.recommendedSide, sideChance: p.topUnder.chanceUnder, last5: p.topUnder.last5, label: p.topUnder.label } : null,
      candidateCount: p.candidateCount,
      defenseRank: p.defenseRank, helps: p.helps, hurts: p.hurts
    }));
  }
  console.log(`Snapshot built: ${manifest.counts.games} games, ${manifest.counts.players} players, ${manifest.counts.picks} current-week picks, ${matchupCount} matchup details; compressed bundle ${(packed.length / 1024 / 1024).toFixed(2)} MB.`);
}
main().catch(err => { console.error('Snapshot build failed:', err); process.exit(1); });
