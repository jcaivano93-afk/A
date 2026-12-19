'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const G = require('./gaps');
const { buildPregameBettingUniverse } = require('./betting-universe');
const STATE_FILE = process.env.VERCEL ? '/tmp/gridiron-edge/automation-state.json' : path.join(__dirname, 'automation-state.json');
try { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); } catch (e) {}
const LOG_CAP = 200, DAILY_STALE_HOURS = 25, FINAL_AVAILABILITY_LEAD_MS = 30 * 60 * 1000;
let state = loadState();
function loadState() {
  let loaded;
  try { loaded = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { loaded = {}; }
  const next = Object.assign({ runs: [], lastDaily: null, lastPreKickoff: {}, frozen: {}, grades: {}, missed: [], freezeMonitoring: { games: {}, attempts: [], missed: [], scans: [] }, finalAvailability: {} }, loaded);
  next.freezeMonitoring ||= { games: {}, attempts: [], missed: [], scans: [] };
  next.freezeMonitoring.games ||= {};
  next.freezeMonitoring.attempts ||= [];
  next.freezeMonitoring.missed ||= [];
  next.freezeMonitoring.scans ||= [];
  next.grades ||= {};
  next.finalAvailability ||= {};
  // One-time migration: preserve old grading metadata, but remove it from the
  // immutable pregame prediction record.
  for (const [gameId, entry] of Object.entries(next.frozen || {})) {
    const pick = entry?.pick;
    if (!pick) continue;
    if (pick.gradedAt && !next.grades[gameId]) {
      next.grades[gameId] = { gradedAt: pick.gradedAt, actual: pick.actual ?? null,
        hit: pick.hit ?? null, missLabel: pick.missLabel ?? null };
    }
    for (const key of ['gradedAt','actual','hit','missLabel']) delete pick[key];
  }
  return next;
}
function saveState() { state.runs = state.runs.slice(0, LOG_CAP); fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); }
function newRun(type, gameId) {
  const run = { id: crypto.randomUUID(), type, gameId: gameId || null, startedAt: new Date().toISOString(), finishedAt: null, durationMs: null, ok: null, steps: [], summary: '', missing: [] };
  state.runs.unshift(run); return run;
}
async function astep(run, name, fn) {
  const t0 = Date.now();
  try { const detail = await fn(); run.steps.push({ name, ok: true, durationMs: Date.now() - t0, detail }); return detail; }
  catch (e) { run.steps.push({ name, ok: false, durationMs: Date.now() - t0, error: String(e) }); throw e; }
}
function finish(run, ok, summary) {
  run.finishedAt = new Date().toISOString(); run.durationMs = new Date(run.finishedAt) - new Date(run.startedAt);
  run.ok = ok; run.summary = summary || (ok ? 'ok' : 'failed'); saveState();
}
function isFrozen(gameId) { return Boolean(state.frozen[gameId]); }
function freeze(gameId, pick, reason, matchupSnapshot = null, evidenceArchive = null) {
  if (state.frozen[gameId]) return state.frozen[gameId];
  let clean = null; if (pick) { clean = JSON.parse(JSON.stringify(pick)); delete clean._matchup; }
  const entry = { frozenAt: new Date().toISOString(), reason, pick: clean, matchupSnapshot: matchupSnapshot ? JSON.parse(JSON.stringify(matchupSnapshot)) : null,
    evidenceArchive: evidenceArchive ? JSON.parse(JSON.stringify(evidenceArchive)) : null };
  state.frozen[gameId] = entry; saveState(); return entry;
}
function frozenEntry(gameId) {
  const entry = state.frozen[gameId];
  return entry ? JSON.parse(JSON.stringify(entry)) : null;
}
function frozenPick(gameId) {
  const pick = state.frozen[gameId]?.pick;
  return pick ? JSON.parse(JSON.stringify(pick)) : null;
}
function frozenMatchup(gameId) {
  const snapshot = state.frozen[gameId]?.matchupSnapshot;
  return snapshot ? JSON.parse(JSON.stringify(snapshot)) : null;
}
function gradeForGame(gameId) {
  const grade = state.grades?.[gameId];
  return grade ? JSON.parse(JSON.stringify(grade)) : null;
}
async function runDaily(ctx) {
  const run = newRun('daily');
  try {
    let week;
    await astep(run, 'detect-week', async () => { const sb = await ctx.fetchScoreboard(); week = G.detectNextWeek(sb).week; return week; });
    await astep(run, 'refresh-files', async () => { const files = await ctx.refreshFiles(); return Object.keys(files).length + ' files'; });
    await astep(run, 'grade-finished', async () => {
      const sb = await ctx.fetchScoreboard(), out = { graded: 0, missing: 0 }, Study = require('./study');
      for (const ev of sb.events || []) {
        if (ev.competitions?.[0]?.status?.type?.state !== 'post') continue;
        const comp = ev.competitions?.[0], teamAbbrs = (comp?.competitors || []).map(c => c.team?.abbreviation).filter(Boolean);
        const eventDay = ev.date ? new Date(ev.date).toISOString().slice(0, 10) : null;
        const matchedSchedule = Object.values(ctx.scheduleByGame || {}).find(g => {
          const sameTeams = teamAbbrs.length === 2 && teamAbbrs.includes(g.home_team) && teamAbbrs.includes(g.away_team);
          const gameDay = String(g.gameday || g.kickoff_iso || '').slice(0, 10);
          const dayDelta = eventDay && gameDay ? Math.abs(Date.parse(`${eventDay}T00:00:00Z`) - Date.parse(`${gameDay}T00:00:00Z`)) : 0;
          return sameTeams && (!eventDay || !gameDay || dayDelta <= 86400000);
        });
        const gameId = (ev.nflverse_game_id && ctx.scheduleByGame[ev.nflverse_game_id]) ? ev.nflverse_game_id : (matchedSchedule?.game_id || ev.id);
        const frozenEntry = state.frozen[gameId];
        const pick = frozenEntry?.pick;
        if (!pick || state.grades?.[gameId]) continue;
        const rows = ctx.statsByGame[gameId]; if (!rows) { out.missing++; continue; }
        const pr = rows.find(r => String(r.gsis_id) === String(pick.player.gsis_id)), actual = pr?.stats?.[pick.prop];
        if (actual == null) { out.missing++; continue; }
        const P = require('./picks'), grade = P.gradePick({ pick, actualStat: actual });
        state.grades[gameId] = { gradedAt: new Date().toISOString(), actual,
          hit: grade.hit, missLabel: grade.missLabel, push: grade.push || false };
        out.graded++;
      }
      return out;
    });
    state.lastDaily = new Date().toISOString(); finish(run, true, `week ${week}`); return run;
  } catch (e) { finish(run, false, String(e)); throw e; }
}
function finalAvailabilityForGame(gameId) {
  const record = state.finalAvailability?.[gameId];
  return record ? JSON.parse(JSON.stringify(record)) : null;
}
function hasValidatedIndependentRosterSource(sourceRefresh, game, kickoffMs) {
  const roster = sourceRefresh?.independentRoster;
  const expectedTeams = [String(game?.home_team || '').toUpperCase(),
    String(game?.away_team || '').toUpperCase()].sort();
  const targetTeams = Array.isArray(roster?.targetTeams) ? roster.targetTeams.map(x => String(x).toUpperCase()).sort() : [];
  const directoryAt = Date.parse(roster?.directoryFetchedAt || '');
  const identity = roster?.independentIdentity;
  if (!identity || !['verified', 'unresolved'].includes(identity.status) ||
      (identity.status === 'unresolved' && (!identity.reason || identity.eligible !== false))) return false;
  if (identity.status === 'verified') {
    const nflUrl = (() => { try { return new URL(identity.sources?.nfl?.url || ''); } catch { return null; } })();
    const espnUrl = (() => { try { return new URL(identity.sources?.espn?.url || ''); } catch { return null; } })();
    const gsisUrl = (() => { try { return new URL(identity.sources?.gsis?.provenance?.url || ''); } catch { return null; } })();
    const nflFetchedAt = Date.parse(identity.sources?.nfl?.fetchedAt || '');
    const espnFetchedAt = Date.parse(identity.sources?.espn?.fetchedAt || '');
    const gsisFetchedAt = Date.parse(identity.sources?.gsis?.provenance?.fetchedAt || '');
    const nflRosterUrl = (() => { try { return new URL(identity.sources?.nfl?.rosterUrl || ''); } catch { return null; } })();
    const nflRosterFetchedAt = Date.parse(identity.sources?.nfl?.rosterFetchedAt || '');
    if (identity.matchedBy !== 'exact_normalized_name_date_of_birth_and_team' ||
        !identity.gsisId || !identity.espnId || !/^\\d{4}-\\d{2}-\\d{2}$/.test(String(identity.dateOfBirth || '')) ||
        !expectedTeams.includes(String(identity.team || '').toUpperCase()) ||
        nflUrl?.protocol !== 'https:' || !['nfl.com','www.nfl.com'].includes(nflUrl.hostname) ||
        !/^\\/players\\/[^/]+\\/?$/i.test(nflUrl.pathname) ||
        espnUrl?.protocol !== 'https:' || espnUrl.hostname !== 'site.api.espn.com' ||
        gsisUrl?.protocol !== 'https:' ||
        !Number.isFinite(nflFetchedAt) || !Number.isFinite(espnFetchedAt) || !Number.isFinite(gsisFetchedAt) ||
        nflFetchedAt >= kickoffMs || espnFetchedAt >= kickoffMs ||
        kickoffMs - nflFetchedAt > 90 * 60 * 1000 || kickoffMs - espnFetchedAt > 90 * 60 * 1000 ||
        nflRosterUrl?.protocol !== 'https:' || !['nfl.com','www.nfl.com'].includes(nflRosterUrl.hostname) ||
        !/^\\/teams\\/[a-z0-9-]+\\/roster$/i.test(nflRosterUrl.pathname) ||
        !Number.isFinite(nflRosterFetchedAt) || nflRosterFetchedAt >= kickoffMs ||
        kickoffMs - nflRosterFetchedAt > 90 * 60 * 1000 ||
        !/^[a-f0-9]{64}$/i.test(String(identity.sources?.nfl?.sha256 || '')) ||
        !Number.isInteger(Number(identity.sources?.nfl?.bytes)) || Number(identity.sources.nfl.bytes) <= 0 ||
        !/^[a-f0-9]{64}$/i.test(String(identity.sources?.nfl?.rosterSha256 || '')) ||
        !Number.isInteger(Number(identity.sources?.nfl?.rosterBytes)) || Number(identity.sources.nfl.rosterBytes) <= 0 ||
        espnUrl.toString() !== String(roster.teamSources?.find(x => String(x.team).toUpperCase() === String(identity.team).toUpperCase())?.url || '')) return false;
  }
  if (roster?.source !== 'ESPN NFL team roster API' || roster.ok !== true ||
      roster.validated !== true || roster.teamsUrl !== 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams' ||
      Number(roster.season) !== Number(game?.season || 2026) ||
      Number(roster.teamCount) !== 32 || !Array.isArray(roster.teamSources) ||
      roster.teamSources.length !== 2 || expectedTeams.some((team, i) => team !== targetTeams[i]) ||
      !/^[a-f0-9]{64}$/i.test(String(roster.directorySha256 || '')) ||
      !Number.isInteger(Number(roster.directoryBytes)) || Number(roster.directoryBytes) <= 0 ||
      !Number.isFinite(directoryAt) || directoryAt >= kickoffMs ||
      kickoffMs - directoryAt > 90 * 60 * 1000) return false;
  const seenTeams = new Set(), seenIds = new Set();
  for (const source of roster.teamSources) {
    let url;
    try { url = new URL(source.url || ''); } catch { return false; }
    const sourceAt = Date.parse(source.sourceTimestamp || '');
    const fetchedAt = Date.parse(source.fetchedAt || '');
    const team = String(source.team || '').toUpperCase();
    const teamId = String(source.teamId || '');
    if (source.source !== 'ESPN NFL team roster API' || !expectedTeams.includes(team) ||
        seenTeams.has(team) || !teamId || seenIds.has(teamId) ||
        url.protocol !== 'https:' || url.hostname !== 'site.api.espn.com' ||
        url.pathname !== `/apis/site/v2/sports/football/nfl/teams/${teamId}/roster` ||
        url.searchParams.get('limit') !== '500' ||
        Number(source.season) !== Number(game?.season || 2026) ||
        !Number.isFinite(sourceAt) || !Number.isFinite(fetchedAt) ||
        sourceAt > fetchedAt + 60000 || sourceAt >= kickoffMs || fetchedAt >= kickoffMs ||
        kickoffMs - sourceAt > 90 * 60 * 1000 || kickoffMs - fetchedAt > 90 * 60 * 1000 ||
        !Number.isInteger(Number(source.rosterCount)) || Number(source.rosterCount) <= 0 ||
        !Number.isInteger(Number(source.activeRosterCount)) || Number(source.activeRosterCount) <= 0 ||
        !/^[a-f0-9]{64}$/i.test(String(source.sha256 || '')) ||
        !Number.isInteger(Number(source.bytes)) || Number(source.bytes) <= 0) return false;
    seenTeams.add(team); seenIds.add(teamId);
  }
  return expectedTeams.every(team => seenTeams.has(team));
}

async function runFinalAvailability(ctx, gameId, game) {
  const existing = finalAvailabilityForGame(gameId);
  if (existing?.status === 'completed') {
    const r = newRun('final-availability', gameId); finish(r, true, 'final availability already recorded'); return r;
  }
  const run = newRun('final-availability', gameId);
  try {
    const kickoffMs = Date.parse(game?.kickoff_iso || '');
    if (!Number.isFinite(kickoffMs)) throw new Error('Final availability requires a valid target kickoff.');
    const remainingMs = kickoffMs - Date.now();
    if (remainingMs <= 0) throw new Error('Target game has already started; refusing final pregame availability adjudication.');
    if (remainingMs > FINAL_AVAILABILITY_LEAD_MS) { finish(run, true, 'final availability not due yet'); return run; }
    if (typeof ctx.adjudicateFinalAvailability !== 'function') throw new Error('Final availability adjudicator is unavailable; preserving frozen prediction and leaving final status unresolved.');
    const adjudication = await astep(run, 'refresh-and-adjudicate-final-availability', async () =>
      ctx.adjudicateFinalAvailability({ game, gameId, frozenEntry: frozenEntry(gameId) }));
    const checkedAtMs = Date.parse(adjudication?.checkedAt || '');
    const expectedGsisId = String(frozenEntry(gameId)?.pick?.player?.gsis_id || '');
    if (!adjudication || !Number.isFinite(checkedAtMs) || checkedAtMs > Date.now() + 60000 || checkedAtMs >= kickoffMs ||
        adjudication.sourceRefresh?.ok !== true || adjudication.sourceRefresh?.validated !== true ||
        !hasValidatedIndependentRosterSource(adjudication.sourceRefresh, game, kickoffMs) ||
        !Array.isArray(adjudication.players) || adjudication.players.length === 0 ||
        !expectedGsisId || !adjudication.players.some(player => String(player?.gsisId || '') === expectedGsisId)) {
      throw new Error('Final availability result lacks a fresh, validated pre-kickoff source refresh or a decision for the frozen player.');
    }
    const seenPlayers = new Set();
    for (const player of adjudication.players) {
      const playerId = String(player?.gsisId || '');
      if (!playerId || seenPlayers.has(playerId) || !['available','questionable','out','unknown'].includes(player.status) ||
          typeof player.eligible !== 'boolean' || !player.reason) {
        throw new Error('Final availability result contains a duplicate, incomplete, or invalid player decision.');
      }
      seenPlayers.add(playerId);
      if ((player.status === 'questionable' || player.status === 'out' || player.status === 'unknown') && player.eligible) {
        throw new Error('Questionable, out, or unknown player cannot be marked eligible by final adjudication.');
      }
    }
    const record = { schemaVersion: 1, status: 'completed', gameId: String(gameId),
      kickoffIso: game.kickoff_iso, checkedAt: new Date(checkedAtMs).toISOString(),
      sourceRefresh: JSON.parse(JSON.stringify(adjudication.sourceRefresh)),
      players: JSON.parse(JSON.stringify(adjudication.players)) };
    state.finalAvailability[gameId] = record;
    saveState();
    finish(run, true, 'final availability recorded separately; frozen prediction unchanged');
    return { ...run, type: 'final-availability', record };
  } catch (error) { finish(run, false, String(error)); throw error; }
}
async function runPreKickoff(ctx, gameId) {
  if (isFrozen(gameId)) {
    const game = ctx.scheduleByGame?.[gameId];
    if (!game) throw new Error('unknown game ' + gameId);
    if (!frozenEntry(gameId)?.pick) {
      const r = newRun('final-availability', gameId);
      finish(r, true, 'no frozen player pick requires final availability adjudication');
      return r;
    }
    return runFinalAvailability(ctx, gameId, game);
  }
  const run = newRun('prekick', gameId);
  try {
    const game = ctx.scheduleByGame[gameId]; if (!game) throw new Error(`unknown game ${gameId}`);
    const kickoffMs = Date.parse(game.kickoff_iso || '');
    if (!Number.isFinite(kickoffMs)) throw new Error('Target game kickoff is missing or invalid; refusing to freeze a pregame prediction.');
    const remainingMs = kickoffMs - Date.now();
    if (remainingMs <= 0) throw new Error('Target game has already started; refusing to freeze a pregame prediction.');
    if (remainingMs > G.KICKOFF_REFRESH_LEAD_MS) throw new Error('Pregame refresh is only allowed inside the one-hour kickoff window.');
    const refreshEvidence = await astep(run, 'refresh', async () => { const evidence = await ctx.refreshInjuryFiles({ bypassCache: true, gameId, kickoffIso: game.kickoff_iso, week: game.week, homeTeam: game.home_team, awayTeam: game.away_team });
      const verified = G.validateRefreshEvidence(evidence, { kickoffIso: game.kickoff_iso, targetWeek: game.week });
      return verified; });
    const targetContext = ctx.contextForGame ? await ctx.contextForGame(gameId) : {
      study: ctx.study, snapsByGame: ctx.snapsByGame || {}, tdContext: ctx.tdContext,
      pbpByGame: ctx.pbpByGame, ftnByGame: ctx.ftnByGame,
    };
    const targetStudy = targetContext.study;
    const cutoff = targetStudy?.pregameCutoff;
    if (!cutoff || String(cutoff.targetGameId) !== String(gameId)) {
      throw new Error(`Target-specific study mismatch for ${gameId}; refusing to build or freeze a pick.`);
    }
    if (Date.parse(cutoff.targetKickoffIso || '') !== Date.parse(game.kickoff_iso || '')) {
      throw new Error(`Target-specific study kickoff mismatch for ${gameId}; refusing to build or freeze a pick.`);
    }
    if (!Array.isArray(cutoff.eligibleGameIds)) throw new Error(`Target-specific study has no audited eligible-game set for ${gameId}.`);
    if (cutoff.sourceAsOfKickoff !== true) throw new Error(`Model source snapshot is not verified as pre-kickoff for ${gameId}.`);
    const resolution = await astep(run, 're-resolve-and-audit-players', async () => {
      const { isExcludedPlayer } = require('./prop-catalog');
      const sourceRoster = (ctx.rowsByGame[gameId] || []).filter(r => !isExcludedPlayer(r));
      const universe = buildPregameBettingUniverse({ roster: sourceRoster,
        snapsByGame: targetContext.snapsByGame || ctx.snapsByGame || {},
        scheduleByGame: ctx.scheduleByGame, statsByGame: ctx.statsByGame || {},
        kickoffIso: game.kickoff_iso, excludePlayer: isExcludedPlayer,
        availabilityForPlayer: player => G.reconcileInjury({ injuriesRows: ctx.injuriesRows,
          rosterRows: ctx.rosterRows, gsisId: player.gsis_id, week: game.week, kickoffIso: game.kickoff_iso }) });
      const roster = universe.players, out = [], audits = [];
      const PlayerAudit = require('./player-audit');
      const NewsSearch = require('./player-news-search');
      for (const r of roster) {
        const audit = PlayerAudit.auditPlayer({ player: r, studyPlayer: targetStudy.players[r.gsis_id],
          snapsByGame: targetContext.snapsByGame || ctx.snapsByGame || {}, rosterHistory: ctx.rosterHistory || ctx.rosterRows, scheduleByGame: ctx.scheduleByGame,
          injuriesRows: ctx.injuriesRows, rosterRows: ctx.rosterRows, week: game.week, kickoffIso: game.kickoff_iso, depthRank: r.depth_rank,
          espnInjuriesFeed: ctx.espnInjuriesFeed, playersByGsis: ctx.playersByGsis || {} });
        audits.push(audit);
      }
      const searchQueue = audits.filter(x => x.needsIndividualReview && !x.hardOut)
        .sort((a, b) => PlayerAudit.verificationPriority(b) - PlayerAudit.verificationPriority(a) || (b.recentSnapShare ?? -1) - (a.recentSnapShare ?? -1) || b.gamesInStudy - a.gamesInStudy).slice(0, 6);
      for (const audit of searchQueue) {
        audit.search = await NewsSearch.searchPlayerNews({ audit, gameId, kickoffIso: game.kickoff_iso, queryIndex: 1 });
        audit.externalSearchStatus = audit.search.status;
      }
      const GameDayAvailability = require('./game-day-availability');
      const gameDayAvailability = await GameDayAvailability.resolveGameDayAvailability({
        game, week: game.week, audits, rosterRows: ctx.rosterRows, kickoffIso: game.kickoff_iso,
      });
      for (let i = 0; i < roster.length; i++) {
        const r = roster[i], audit = audits[i], inj = audit.injury;
        if (!inj.playable || audit.reviewRequired || audit.hardOut) continue;
        const el = G.eligible({ injury: inj, team: r.team, week: game.week });
        if (el.ok) out.push({ ...r, injury: inj, playerAudit: audit });
      }
      return { eligible: out, audits, held: audits.filter(x => x.reviewRequired).length,
        universeSummary: universe.summary, gameDayAvailability,
        searches: searchQueue.length, searchStatuses: searchQueue.map(x => x.externalSearchStatus) };
    });
    const eligible = resolution.eligible;
    const pick = await astep(run, 're-pick', async () => {
      if (!eligible.length) return null;
      const P = require('./picks');
      const weights = (() => { try { return require('./tune').loadWeights(); } catch (e) { return null; } })() || require('./tuning').DEFAULT_WEIGHTS;
      return P.pickGame({ gameId, study: targetStudy, propTrust: ctx.propTrust, eligiblePlayers: eligible, weights,
        gameCtx: { roof: game.roof, spread: game.spread_line, homeTeam: game.home_team, awayTeam: game.away_team },
        tdContext: targetContext.tdContext, pbpByGame: targetContext.pbpByGame, ftnByGame: targetContext.ftnByGame, playersByGsis: ctx.playersByGsis });
    });
    const matchupSnapshot = pick && ctx.buildMatchup ? await astep(run, 'snapshot-matchup', async () => ctx.buildMatchup(pick, gameId, targetContext)) : null;
    if (matchupSnapshot) { matchupSnapshot.pregameCutoff = targetStudy.pregameCutoff; matchupSnapshot.contextPolicy = 'target-specific-v2'; }
    if (pick) pick.pregameCutoff = targetStudy.pregameCutoff;
    let evidenceArchive = null;
    if (ctx.requireEvidenceArchive === true) {
      if (typeof ctx.archivePregameEvidence !== 'function') throw new Error('Immutable pregame evidence archiver is unavailable; refusing to freeze.');
      evidenceArchive = await astep(run, 'archive-pregame-evidence', async () => {
        const archived = await ctx.archivePregameEvidence({ gameId, game, targetContext, targetStudy,
          rosterRows: ctx.rowsByGame?.[gameId] || [], rosterHistory: ctx.rosterHistory || ctx.rosterRows || [],
          injuriesRows: ctx.injuriesRows || [], playersByGsis: ctx.playersByGsis || {},
          eligiblePlayers: eligible, audits: resolution.audits, pick, matchupSnapshot, refreshEvidence });
        if (!archived || archived.gameId !== String(gameId) || !/^[a-f0-9]{64}$/.test(String(archived.sha256 || '')) ||
            !archived.pathname || !Number.isFinite(Number(archived.bytes)) || Number(archived.bytes) <= 0 ||
            archived.targetKickoffIso !== game.kickoff_iso || !/^[a-f0-9]{64}$/.test(String(archived.sourceManifestSha256 || '')) ||
            !archived.sourceArchive || !/^[a-f0-9]{64}$/.test(String(archived.sourceArchive.sha256 || '')) ||
            !Number.isFinite(Number(archived.sourceArchive.bytes)) || Number(archived.sourceArchive.bytes) <= 0 ||
            archived.sourceArchive.pathname !== `gridiron-edge/pregame-source/${archived.sourceArchive.sha256}.tar.gz` ||
            archived.sourceArchive.sourceManifestSha256 !== archived.sourceManifestSha256) {
          throw new Error('Pregame evidence archive did not return a complete immutable archive reference.');
        }
        return archived;
      });
    }
    await astep(run, 'freeze', async () => { freeze(gameId, pick, 'pre-kickoff', matchupSnapshot, evidenceArchive); state.lastPreKickoff[gameId] = new Date().toISOString(); return 'frozen'; });
    finish(run, true, 'frozen');
    // If the first successful freeze occurs inside the final 30-minute window,
    // adjudicate availability immediately rather than waiting for another poll.
    return remainingMs <= FINAL_AVAILABILITY_LEAD_MS && frozenEntry(gameId)?.pick?.player?.gsis_id
      ? runFinalAvailability(ctx, gameId, game) : run;
  } catch (e) { finish(run, false, String(e)); throw e; }
}
async function runCatchUp(ctx) {
  const run = newRun('catchup');
  try {
    const lastDaily = state.lastDaily ? new Date(state.lastDaily).getTime() : 0, dailyOverdue = !lastDaily || (Date.now() - lastDaily) > DAILY_STALE_HOURS * 3600000;
    if (dailyOverdue) { run.missing.push('daily overdue — ran now'); try { await runDaily(ctx); } catch (e) { run.missing.push('daily retry failed: ' + e); } }
    finish(run, true, run.missing.length ? run.missing.join('; ') : 'nothing missed'); return run;
  } catch (e) { finish(run, false, String(e)); throw e; }
}
function armAll(ctx) {
  G.armDaily(async () => { await runDaily(ctx); });
  const upcoming = Object.values(ctx.scheduleByGame).filter(g => new Date(g.kickoff_iso).getTime() > Date.now()).slice(0, 20).map(g => ({ id: g.game_id, kickoffIso: g.kickoff_iso, run: () => runPreKickoff(ctx, g.game_id) }));
  const sched = G.scheduleKickoffJobs(upcoming);
  setImmediate(() => { runCatchUp(ctx).catch(e => console.error('[catchup]', e)); });
  return { cancel: sched.cancel, prekickScheduled: sched.scheduled };
}
function recordFreezeScan({ checkedAt = new Date().toISOString(), games = [], attempts = [] } = {}) {
  const checkedMs = Date.parse(checkedAt);
  if (!Number.isFinite(checkedMs)) throw new Error('Freeze scan requires a valid checkedAt timestamp.');
  const monitor = state.freezeMonitoring;
  for (const game of games) {
    const gameId = String(game?.game_id || game?.id || '');
    const kickoffMs = Date.parse(game?.kickoff_iso || game?.kickoffIso || '');
    if (!gameId || !Number.isFinite(kickoffMs)) continue;
    const entry = monitor.games[gameId] ||= { gameId, kickoffIso: new Date(kickoffMs).toISOString(),
      firstObservedAt: null, lastObservedAt: null, lastAttemptAt: null, lastAttemptOk: null, missedAt: null };
    entry.lastObservedAt = checkedAt;
    if (kickoffMs > checkedMs && !entry.firstObservedAt) entry.firstObservedAt = checkedAt;
    if (kickoffMs <= checkedMs && entry.firstObservedAt && kickoffMs > Date.parse(entry.firstObservedAt) &&
        !isFrozen(gameId) && !entry.missedAt) {
      entry.missedAt = checkedAt;
      entry.missedReason = 'Kickoff passed without a verified pregame freeze.';
      monitor.missed.unshift({ gameId, kickoffIso: entry.kickoffIso, firstObservedAt: entry.firstObservedAt,
        missedAt: checkedAt, reason: entry.missedReason });
    }
  }
  for (const attempt of attempts) {
    const gameId = String(attempt?.gameId || '');
    if (gameId && monitor.games[gameId]) {
      monitor.games[gameId].lastAttemptAt = checkedAt;
      monitor.games[gameId].lastAttemptOk = attempt.ok === true;
    }
    monitor.attempts.unshift({ ...attempt, attemptedAt: checkedAt });
  }
  monitor.attempts = monitor.attempts.slice(0, 200);
  monitor.missed = monitor.missed.slice(0, 200);
  monitor.scans.unshift({ checkedAt, gamesObserved: games.length, attempts: attempts.length,
    missedCount: monitor.missed.length });
  monitor.scans = monitor.scans.slice(0, 100);
  monitor.lastScanAt = checkedAt;
  saveState();
  return { lastScanAt: monitor.lastScanAt, monitoredGameCount: Object.keys(monitor.games).length,
    missedCount: monitor.missed.length, attemptCount: monitor.attempts.length };
}
function getLog(limit) { return state.runs.slice(0, limit || 50); }
function getMissed() { return state.missed.slice(-50); }
function getLastRuns() { const monitor = state.freezeMonitoring || {}; return { daily: state.lastDaily, prekick: state.lastPreKickoff, frozenCount: Object.keys(state.frozen).length, missedCount: (monitor.missed || []).length, freezeMonitoringEnabled: Boolean(monitor.lastScanAt), lastFreezeScanAt: monitor.lastScanAt || null, monitoredGameCount: Object.keys(monitor.games || {}).length, freezeAttemptCount: (monitor.attempts || []).length }; }
module.exports = { runDaily, runPreKickoff, runCatchUp, armAll, freeze, frozenEntry, frozenPick, frozenMatchup, gradeForGame, finalAvailabilityForGame, isFrozen, recordFreezeScan, getLog, getMissed, getLastRuns };
