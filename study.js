'use strict';
const fs = require('fs');
const path = require('path');
const TdCtx = require('./td-context');
const { normalizeNoPlayStatus } = require('./no-play-evidence');

const STATE_FILE = path.join(__dirname, 'study-state.json');
const HALF_LIFE = 6, HALF_LIFE_ROLE = 3, SHRINK_K = 5, ROLE_DELTA = 0.20, TRUST_PRIOR = 0.5, TRUST_STRENGTH = 4, TREND_REL = 0.05;
const NON_ADDITIVE_DEFENSE_STATS = new Set(['passing_cpoe', 'target_share', 'air_yards_share', 'wopr']);

function recencyWeight(week, currentWeek, halfLife) {
  const d = Math.max(0, currentWeek - week);
  return Math.pow(0.5, d / (halfLife || HALF_LIFE));
}
function mean(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }
function median(a) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function linregSlope(vals) { const n = vals.length; if (n < 2) return 0; const xm = (n - 1) / 2; const ym = mean(vals); let num = 0, den = 0; for (let i = 0; i < n; i++) { num += (i - xm) * (vals[i] - ym); den += (i - xm) ** 2; } return den ? num / den : 0; }
function trendLabel(slope, ym) { if (ym == null || ym === 0) return 'steady'; const rel = slope / Math.abs(ym); if (rel > TREND_REL) return 'up'; if (rel < -TREND_REL) return 'down'; return 'steady'; }
function chronologicalGameCompare(a, b, scheduleByGame) {
  const timeFor = game => {
    const scheduled = scheduleByGame?.[game.game_id];
    const value = Date.parse(scheduled?.kickoff_iso || scheduled?.gameday || '');
    return Number.isFinite(value) ? value : 0;
  };
  return timeFor(a) - timeFor(b) || Number(a.week) - Number(b.week)
    || String(a.game_id).localeCompare(String(b.game_id));
}

function otherTeam(scheduleByGame, game_id, team) { const g = scheduleByGame[game_id]; if (!g) return null; if (g.home_team === team) return g.away_team; if (g.away_team === team) return g.home_team; return null; }

function buildDefenseRanks({ stats, scheduleByGame, cutoffWeek, pbp, playersPos }) {
  // Build game-level offensive totals first. Averaging player rows gives extra
  // weight to games with more participating players and is not a defensive
  // per-game allowance calculation.
  const offenseTotals = new Map();
  const teamGameRows = new Set();
  const positionGameRows = new Set();
  const positionStatRows = new Set();
  const statNamesByPos = {};
  const defenderTotals = new Map();
  const defenderRowCounts = new Map();
  const defenderKnownStatRowCounts = new Map();
  const defenderTeamGameRows = new Set();
  const defenderStatNamesByPos = {};
  const defenderPositions = ['DL','LB','DB'];
  const defenderProps = new Set(['sacks']);
  const pbpGames = new Set((pbp || []).map(play => String(play.game_id)));
  const epaOpportunityTypes = {
    passing_epa: new Set(['pass', 'qb_spike']),
    rushing_epa: new Set(['run', 'qb_kneel']),
    receiving_epa: null,
  };
  const playerPositionByGame = new Map();
  const playerPosition = new Map(Object.entries(playersPos || {}).map(([id, pos]) => [String(id), String(pos || '').toUpperCase()]));
  const epaOpportunityPlayers = new Map();
  const epaOpportunityCounts = new Map();
  const epaKnownPlayers = new Map();
  const epaUnmappedOpportunityGames = new Set();
  const addSetValue = (map, key, value) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(String(value));
  };

  for (const row of stats || []) {
    if (!row || !row.game_id || !row.team || !row.position || Number(row.week) > cutoffWeek) continue;
    const rawPos = String(row.position).toUpperCase();
    const team = String(row.team).toUpperCase();
    const gameId = String(row.game_id);
    const playerId = row.gsis_id != null ? String(row.gsis_id) : null;
    if (playerId) {
      playerPositionByGame.set(`${gameId}|${playerId}`, rawPos);
      playerPosition.set(playerId, rawPos);
    }
    if (defenderPositions.includes(rawPos)) {
      defenderTeamGameRows.add(`${gameId}|${team}`);
      const dKey = `${gameId}|${team}|${rawPos}`;
      defenderRowCounts.set(dKey, (defenderRowCounts.get(dKey) || 0) + 1);
      if (!defenderTotals.has(dKey)) defenderTotals.set(dKey, {});
      const dTotals = defenderTotals.get(dKey);
      for (const stat of defenderProps) {
        const rawValue = row.stats?.[stat];
        if (rawValue == null || rawValue === '') continue;
        const value = Number(rawValue);
        if (!Number.isFinite(value)) continue;
        defenderKnownStatRowCounts.set(`${dKey}|${stat}`, (defenderKnownStatRowCounts.get(`${dKey}|${stat}`) || 0) + 1);
        dTotals[stat] = (dTotals[stat] || 0) + value;
        (defenderStatNamesByPos[rawPos] ||= new Set()).add(stat);
      }
    }
    const pos = rawPos === 'FB' ? 'RB' : rawPos;
    if (!['QB', 'RB', 'WR', 'TE'].includes(pos)) continue;
    teamGameRows.add(`${gameId}|${team}`);
    const key = `${gameId}|${team}|${pos}`;
    positionGameRows.add(key);
    if (!offenseTotals.has(key)) offenseTotals.set(key, {});
    const totals = offenseTotals.get(key);
    for (const [stat, rawValue] of Object.entries(row.stats || {})) {
      if (rawValue == null || rawValue === '') continue;
      const value = Number(rawValue);
      if (!Number.isFinite(value)) continue;
      totals[stat] = (totals[stat] || 0) + value;
      positionStatRows.add(`${gameId}|${team}|${pos}|${stat}`);
      if (!NON_ADDITIVE_DEFENSE_STATS.has(stat)) (statNamesByPos[pos] ||= new Set()).add(stat);
      if (playerId && ['passing_epa', 'rushing_epa', 'receiving_epa'].includes(stat)) {
        addSetValue(epaKnownPlayers, `${gameId}|${team}|${pos}|${stat}`, playerId);
      }
    }
  }

  // nflfastR creates EPA aggregates only when the corresponding play event
  // exists. A missing position/game EPA value is a verified zero only when
  // PBP confirms that the position had no qualifying opportunities.
  const addEpaOpportunity = (play, metric, id) => {
    if (!play?.game_id) return;
    const gameId = String(play.game_id);
    if (!id || !play.posteam) {
      epaUnmappedOpportunityGames.add(`${gameId}|${metric}`);
      return;
    }
    const playerId = String(id);
    const rawPos = playerPositionByGame.get(`${gameId}|${playerId}`) || playerPosition.get(playerId);
    if (!rawPos) {
      epaUnmappedOpportunityGames.add(`${gameId}|${metric}`);
      return;
    }
    const pos = ['FB', 'HB'].includes(String(rawPos).toUpperCase()) ? 'RB' : String(rawPos).toUpperCase();
    const key = `${gameId}|${String(play.posteam).toUpperCase()}|${pos}|${metric}`;
    addSetValue(epaOpportunityPlayers, key, playerId);
    epaOpportunityCounts.set(key, (epaOpportunityCounts.get(key) || 0) + 1);
  };
  for (const play of pbp || []) {
    if (!play?.game_id || Number(play.week) > cutoffWeek) continue;
    if (epaOpportunityTypes.passing_epa?.has(String(play.play_type))) {
      addEpaOpportunity(play, 'passing_epa', play.passer_player_id);
    }
    if (epaOpportunityTypes.rushing_epa?.has(String(play.play_type))) {
      addEpaOpportunity(play, 'rushing_epa', play.rusher_player_id);
    }
    if (play.receiver_player_id) addEpaOpportunity(play, 'receiving_epa', play.receiver_player_id);
  }

  const scheduled = Object.values(scheduleByGame || {})
    .filter(g => {
      if (!g || !g.game_id || Number(g.week) > cutoffWeek || String(g.season_type || g.game_type || 'REG').toUpperCase() !== 'REG') return false;
      const hasFinalScore = g.home_score != null && g.home_score !== '' && g.away_score != null && g.away_score !== '';
      const hasAnyStats = teamGameRows.has(`${g.game_id}|${String(g.home_team || '').toUpperCase()}`) || teamGameRows.has(`${g.game_id}|${String(g.away_team || '').toUpperCase()}`);
      return hasFinalScore || hasAnyStats;
    })
    .sort((a, b) => {
      const da = Date.parse(a.kickoff_iso || a.gameday || '') || 0;
      const db = Date.parse(b.kickoff_iso || b.gameday || '') || 0;
      return da - db || Number(a.week) - Number(b.week) || String(a.game_id).localeCompare(String(b.game_id));
    });

  const defenseGames = {};
  const missingGames = {};
  for (const game of scheduled) {
    const home = String(game.home_team || '').toUpperCase();
    const away = String(game.away_team || '').toUpperCase();
    if (!home || !away) continue;
    for (const [defense, offense] of [[home, away], [away, home]]) {
      const key = `${game.game_id}|${offense}`;
      const available = teamGameRows.has(key);
      if (!available) (missingGames[defense] ||= []).push({ game_id: game.game_id, week: Number(game.week), opponent: offense });
      const totals = {};
      for (const pos of ['QB', 'RB', 'WR', 'TE']) {
        const posKey = `${game.game_id}|${offense}|${pos}`;
        const source = offenseTotals.get(posKey) || {};
        const positionTotals = {};
        const candidateStats = new Set([
          ...Object.keys(source),
          ...Array.from(statNamesByPos[pos] || []),
        ]);
        for (const stat of candidateStats) {
          const rawValue = source[stat];
          if (rawValue != null && Number.isFinite(Number(rawValue))) {
            if (!['passing_epa', 'rushing_epa', 'receiving_epa'].includes(stat)) {
              positionTotals[stat] = Number(rawValue);
              continue;
            }
            const opportunityKey = `${game.game_id}|${offense}|${pos}|${stat}`;
            const eventPlayers = epaOpportunityPlayers.get(opportunityKey) || new Set();
            const knownPlayers = epaKnownPlayers.get(opportunityKey) || new Set();
            const allEventPlayersKnown = Array.from(eventPlayers).every(id => knownPlayers.has(id));
            const hasUnmappedEvents = epaUnmappedOpportunityGames.has(`${game.game_id}|${stat}`);
            if (allEventPlayersKnown && !hasUnmappedEvents) positionTotals[stat] = Number(rawValue);
            continue;
          }
          if (!available || !pbpGames.has(String(game.game_id)) || !['passing_epa', 'rushing_epa', 'receiving_epa'].includes(stat)) continue;
          const opportunityKey = `${game.game_id}|${offense}|${pos}|${stat}`;
          const eventPlayers = epaOpportunityPlayers.get(opportunityKey) || new Set();
          const hasUnmappedEvents = epaUnmappedOpportunityGames.has(`${game.game_id}|${stat}`);
          if ((epaOpportunityCounts.get(opportunityKey) || 0) === 0 && !hasUnmappedEvents) positionTotals[stat] = 0;
        }
        totals[pos] = Object.keys(positionTotals).length ? positionTotals : null;
      }
      (defenseGames[defense] ||= []).push({
        game_id: game.game_id,
        week: Number(game.week),
        date: game.gameday || game.kickoff_iso || null,
        opponent: offense,
        available,
        totals,
      });
    }
  }

  const ranks = {};
  const positions = ['QB', 'RB', 'WR', 'TE'];
  for (const pos of positions) {
    ranks[pos] = {};
    for (const stat of (statNamesByPos[pos] || [])) {
      const rows = [];
      for (const [team, games] of Object.entries(defenseGames)) {
        if (!games.length) continue;
        const hasValue = g => g.totals[pos] != null && Number.isFinite(Number(g.totals[pos][stat]));
        const values = games.filter(hasValue).map(g => Number(g.totals[pos][stat]));
        if (!values.length) continue;
        const recentGames = games.slice(-5);
        const recentValues = recentGames.filter(hasValue).map(g => Number(g.totals[pos][stat]));
        rows.push({
          team,
          mean: mean(values),
          n: values.length,
          seasonScheduledN: games.length,
          last5Mean: mean(recentValues),
          last5N: recentValues.length,
          last5ScheduledN: recentGames.length,
          last5Complete: recentGames.length === 5 && recentValues.length === 5,
          gameLog: games.map(g => {
            const allowed = hasValue(g) ? Number(g.totals[pos][stat]) : null;
            const isEpa = ['passing_epa', 'rushing_epa', 'receiving_epa'].includes(stat);
            const opportunityKey = `${g.game_id}|${g.opponent}|${pos}|${stat}`;
            const opportunityPlayers = epaOpportunityPlayers.get(opportunityKey) || new Set();
            const opportunityCount = isEpa ? (epaOpportunityCounts.get(opportunityKey) || 0) : null;
            const hasUnmappedEvents = isEpa && epaUnmappedOpportunityGames.has(`${g.game_id}|${stat}`);
            const hasPbpGame = pbpGames.has(String(g.game_id));
            const zeroOpportunity = isEpa && hasPbpGame && allowed === 0 && opportunityCount === 0 && !hasUnmappedEvents;
            return {
              game_id: g.game_id, week: g.week, date: g.date, opponent: g.opponent,
              allowed, opportunityCount,
              dataStatus: zeroOpportunity ? 'verified_zero_opportunity'
                : hasValue(g) ? 'verified'
                  : hasUnmappedEvents ? 'unmapped_opportunity_player'
                    : isEpa && !hasPbpGame ? 'missing_pbp_game'
                      : isEpa && opportunityCount > 0 ? 'missing_source_stat_for_opportunity' : 'missing',
            };
          }),
          missingGames: (missingGames[team] || []).slice(),
        });
      }
      if (!rows.length) continue;
      const seasonSorted = rows.filter(r => r.n === r.seasonScheduledN)
        .sort((a, b) => a.mean - b.mean || a.team.localeCompare(b.team));
      const seasonRanks = new Map(seasonSorted.map((r, i) => [r.team, i + 1]));
      const recentSorted = rows.filter(r => r.last5Complete)
        .sort((a, b) => a.last5Mean - b.last5Mean || a.team.localeCompare(b.team));
      const recentRanks = new Map(recentSorted.map((r, i) => [r.team, i + 1]));
      ranks[pos][stat] = {};
      for (const r of rows) {
        ranks[pos][stat][r.team] = {
          rank: seasonRanks.get(r.team) ?? null,
          seasonComplete: r.n === r.seasonScheduledN,
          allowed: +r.mean.toFixed(2),
          last5Rank: recentRanks.get(r.team) ?? null,
          last5Allowed: r.last5Mean != null ? +r.last5Mean.toFixed(2) : null,
          n: r.n,
          seasonScheduledN: r.seasonScheduledN,
          last5N: r.last5N,
          last5ScheduledN: r.last5ScheduledN,
          last5Complete: r.last5Complete,
          gameLog: r.gameLog,
          missingGames: r.missingGames,
        };
      }
    }
  }
  // For defensive player props, measure the defensive production generated
  // against each offense. This is the opponent's allowance to opposing defenders.
  const defenderGamesAllowed = {};
  for (const game of scheduled) {
    const home = String(game.home_team || '').toUpperCase();
    const away = String(game.away_team || '').toUpperCase();
    if (!home || !away) continue;
    for (const [offense, defense] of [[home, away], [away, home]]) {
      const available = defenderTeamGameRows.has(`${game.game_id}|${defense}`);
      const totals = {};
      for (const pos of defenderPositions) {
        const positionKey = `${game.game_id}|${defense}|${pos}`;
        const expectedRows = defenderRowCounts.get(positionKey) || 0;
        const knownRows = defenderKnownStatRowCounts.get(`${positionKey}|sacks`) || 0;
        totals[pos] = available && expectedRows > 0 && knownRows === expectedRows
          ? (defenderTotals.get(positionKey) || {}) : null;
      }
      (defenderGamesAllowed[offense] ||= []).push({ game_id: game.game_id, week: Number(game.week), date: game.gameday || game.kickoff_iso || null, opponent: defense, available, totals });
    }
  }
  for (const pos of defenderPositions) {
    for (const stat of (defenderStatNamesByPos[pos] || defenderProps)) {
      const rows = [];
      for (const [offense, games] of Object.entries(defenderGamesAllowed)) {
        if (!games.length) continue;
        const hasValue = g => g.totals[pos] != null && g.totals[pos][stat] != null
          && Number.isFinite(Number(g.totals[pos][stat]));
        const values = games.filter(hasValue).map(g => Number(g.totals[pos][stat]));
        if (!values.length) continue;
        const recentGames = games.slice(-5);
        const recentValues = recentGames.filter(hasValue).map(g => Number(g.totals[pos][stat]));
        rows.push({
          team: offense, mean: mean(values), n: values.length, seasonScheduledN: games.length,
          last5Mean: mean(recentValues), last5N: recentValues.length, last5ScheduledN: recentGames.length,
          last5Complete: recentGames.length === 5 && recentValues.length === 5,
          gameLog: games.map(g => ({ game_id: g.game_id, week: g.week, date: g.date, opponent: g.opponent,
            allowed: hasValue(g) ? Number(g.totals[pos][stat]) : null, dataStatus: hasValue(g) ? 'verified' : 'missing' })),
          missingGames: games.filter(g => !g.available).map(g => ({ game_id: g.game_id, week: g.week, opponent: g.opponent })),
        });
      }
      if (!rows.length) continue;
      const seasonSorted = rows.filter(r => r.n === r.seasonScheduledN).sort((a,b) => a.mean - b.mean || a.team.localeCompare(b.team));
      const seasonRanks = new Map(seasonSorted.map((r,i) => [r.team, i + 1]));
      const recentSorted = rows.filter(r => r.last5Complete).sort((a,b) => a.last5Mean - b.last5Mean || a.team.localeCompare(b.team));
      const recentRanks = new Map(recentSorted.map((r,i) => [r.team, i + 1]));
      ranks[pos] ||= {};
      ranks[pos][stat] ||= {};
      for (const r of rows) ranks[pos][stat][r.team] = {
        rank: seasonRanks.get(r.team) ?? null, seasonComplete: r.n === r.seasonScheduledN,
        allowed: +r.mean.toFixed(2), last5Rank: recentRanks.get(r.team) ?? null,
        last5Allowed: r.last5Mean != null ? +r.last5Mean.toFixed(2) : null,
        n: r.n, seasonScheduledN: r.seasonScheduledN, last5N: r.last5N,
        last5ScheduledN: r.last5ScheduledN, last5Complete: r.last5Complete,
        gameLog: r.gameLog, missingGames: r.missingGames,
      };
    }
  }
  return ranks;
}
function buildPlayerTendencies({ stats, snapsByGame, scheduleByGame, cutoffWeek }) {
  const byPlayer = {};
  const seenPlayerGames = new Set();
  for (const s of stats || []) {
    if (!s || s.week > cutoffWeek || !s.gsis_id || !s.game_id) continue;
    const id = String(s.gsis_id);
    if (!byPlayer[id]) byPlayer[id] = { gsis_id: id, position: s.position, team: s.team, games: [] };
    byPlayer[id].games.push({ ...s, appearanceSource: 'player_stats' });
    seenPlayerGames.add(`${id}|${s.game_id}`);
  }

  // Snap records can establish that a player appeared, but they do not prove
  // that every absent box-score statistic was zero. Keep snap-only appearances
  // for appearance counts while leaving their market statistics unknown.
  const appearancePositions = new Set(['QB','RB','WR','TE','FB','DL','LB','DB','K','P']);
  const numericIfPresent = value => value !== null && value !== undefined && value !== ''
    && Number.isFinite(Number(value)) ? Number(value) : null;
  for (const [gameId, rows] of Object.entries(snapsByGame || {})) {
    for (const snap of rows || []) {
      const id = snap.gsis_id || snap.player_id;
      const position = String(snap.position || '').toUpperCase();
      if (!id || !appearancePositions.has(position) || Number(snap.week) > cutoffWeek) continue;
      const offensiveSnaps = numericIfPresent(snap.offense_snaps ?? snap.offensive_snaps);
      const offensiveShare = numericIfPresent(snap.offense_pct ?? snap.offense_snap_pct ?? snap.snap_share);
      const defensiveSnaps = numericIfPresent(snap.defense_snaps ?? snap.def_snaps);
      const specialTeamsSnaps = numericIfPresent(snap.st_snaps ?? snap.special_teams_snaps);
      const hasRelevantSnaps = ['DL','LB','DB'].includes(position)
        ? defensiveSnaps > 0
        : ['K','P'].includes(position)
          ? specialTeamsSnaps > 0
          : (offensiveSnaps > 0 || offensiveShare > 0);
      if (!hasRelevantSnaps) continue;
      const key = `${id}|${gameId}`;
      if (seenPlayerGames.has(key)) continue;
      const game = {
        gsis_id: String(id), game_id: gameId, week: Number(snap.week),
        team: snap.team || snap.recent_team || null, position,
        stats: {}, appearanceSource: 'snaps_only_stats_unknown',
      };
      if (!byPlayer[id]) byPlayer[id] = { gsis_id: String(id), position, team: game.team, games: [] };
      byPlayer[id].games.push(game);
      seenPlayerGames.add(key);
    }
  }
  const out = {};
  for (const id in byPlayer) {
    const p = byPlayer[id];
    p.games.sort((a, b) => chronologicalGameCompare(a, b, scheduleByGame));
    const latestKnownGame = [...p.games].reverse().find(game => game.position || game.team);
    if (latestKnownGame?.position) p.position = latestKnownGame.position;
    if (latestKnownGame?.team) p.team = latestKnownGame.team;
    let roleChange = false, recentSnap = null, earlierSnap = null;
    const snapPairs = p.games.map(g => {
      const arr = snapsByGame[g.game_id] || [];
      const r = arr.find(x => String(x.gsis_id || x.player_id) === String(id));
      if (!r) return null;
      const position = String(r.position || p.position || '').toUpperCase();
      const rawShare = r.snap_share ?? (
        ['DL','LB','DB'].includes(position) ? r.defense_pct
          : ['K','P'].includes(position) ? r.st_pct : r.offense_pct
      );
      return numericIfPresent(rawShare ?? r.pct);
    });
    const recentSnapValues = snapPairs.slice(-3).filter(value => value != null);
    const earlierSnapValues = snapPairs.slice(0, -3).filter(value => value != null);
    if (snapPairs.length >= 5 && recentSnapValues.length === 3 && earlierSnapValues.length >= 2) {
      recentSnap = mean(recentSnapValues);
      earlierSnap = mean(earlierSnapValues);
      if (recentSnap != null && earlierSnap != null && Math.abs(recentSnap - earlierSnap) > ROLE_DELTA) roleChange = true;
    }
    const hl = roleChange ? HALF_LIFE_ROLE : HALF_LIFE;
    const statNames = new Set();
    for (const g of p.games) for (const k in g.stats) statNames.add(k);
    const tendencies = {};
    for (const stat of statNames) {
      const rows = p.games.filter(g => g.stats[stat] != null);
      if (!rows.length) continue;
      const values = rows.map(r => r.stats[stat]);
      const weeks = rows.map(r => r.week);
      const weights = weeks.map(w => recencyWeight(w, cutoffWeek, hl));
      const wSum = weights.reduce((a, b) => a + b, 0);
      const wMean = wSum ? values.reduce((a, v, i) => a + v * weights[i], 0) / wSum : mean(values);
      const rawMean = mean(values);
      const last5Games = p.games.slice(-5);
      const last5 = last5Games.map(game => {
        const value = game.stats[stat];
        return value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
      });
      const recentValues = last5.filter(value => value != null);
      const last5Complete = last5Games.length === 5 && recentValues.length === 5;
      const recentMean = mean(recentValues);
      const slope = last5Complete ? linregSlope(recentValues) : null;
      tendencies[stat] = {
        n: values.length, mean: +rawMean.toFixed(2), weightedMean: +wMean.toFixed(2),
        median: +median(values).toFixed(2), low: Math.min(...values), high: Math.max(...values),
        last5, last5N: recentValues.length, last5AppearanceN: last5Games.length,
        last5Complete, last5Mean: recentMean != null ? +recentMean.toFixed(2) : null,
        last5vsSeason: rawMean && recentMean != null ? +((recentMean - rawMean) / rawMean).toFixed(3) : null,
        trend: last5Complete ? trendLabel(slope, rawMean) : 'unknown',
        slope: slope != null ? +slope.toFixed(3) : null,
        roleChange, recentSnapShare: recentSnap, earlierSnapShare: earlierSnap,
      };
    }
    out[id] = {
      position: p.position, team: p.team, nGames: p.games.length, roleChange, tendencies,
      recentGames: p.games.slice(-5).map(g => ({ game_id: g.game_id, week: g.week, opponent: otherTeam(scheduleByGame, g.game_id, g.team), appearanceSource: g.appearanceSource || 'player_stats', stats: g.stats })),
      fullGames: p.games.map(g => ({ game_id: g.game_id, week: g.week, opponent: otherTeam(scheduleByGame, g.game_id, g.team), appearanceSource: g.appearanceSource || 'player_stats', stats: g.stats })),
    };
  }
  return out;
}

function buildLongestReceptionTendencies({ players, pbp, cutoffWeek }) {
  // A longest catch is verified only when the PBP catch count reconciles to the
  // player's official reception count for that game.
  const longestByPlayerGame = new Map();
  const catchesByPlayerGame = new Map();
  const knownCatchYardsByPlayerGame = new Map();
  for (const play of pbp || []) {
    if (!play || Number(play.week) > cutoffWeek || Number(play.complete_pass) !== 1) continue;
    const playerId = play.receiver_player_id || play.receiver_id || null;
    const gameId = play.game_id || null;
    if (!playerId || !gameId) continue;
    const key = `${playerId}|${gameId}`;
    // Count every completed catch before checking yardage. A catch with missing
    // yards must not disappear from the reconciliation denominator.
    catchesByPlayerGame.set(key, (catchesByPlayerGame.get(key) || 0) + 1);
    if (play.receiving_yards == null || play.receiving_yards === '') continue;
    const yards = Number(play.receiving_yards);
    if (!Number.isFinite(yards)) continue;
    knownCatchYardsByPlayerGame.set(key, (knownCatchYardsByPlayerGame.get(key) || 0) + 1);
    longestByPlayerGame.set(key, Math.max(longestByPlayerGame.has(key) ? longestByPlayerGame.get(key) : -Infinity, yards));
  }

  for (const [id, player] of Object.entries(players || {})) {
    const games = player.fullGames || [];
    const valueByGame = new Map();
    const observations = games.map(game => {
      const key = `${id}|${game.game_id}`;
      const receptions = game.stats?.receptions;
      const observedCatches = catchesByPlayerGame.get(key) || 0;
      if (receptions == null || receptions === '' || !Number.isFinite(Number(receptions))) return null;
      if (Number(receptions) === 0 && observedCatches === 0) {
        valueByGame.set(game.game_id, 0);
        return { week: Number(game.week), value: 0 };
      }
      if (Number(receptions) > 0 && observedCatches === Number(receptions)
        && (knownCatchYardsByPlayerGame.get(key) || 0) === Number(receptions)
        && longestByPlayerGame.has(key)) {
        const value = longestByPlayerGame.get(key);
        valueByGame.set(game.game_id, value);
        return { week: Number(game.week), value };
      }
      return null;
    }).filter(Boolean);
    if (!observations.length) { delete player.tendencies.longest_reception; continue; }
    const values = observations.map(x => x.value);
    const weeks = observations.map(x => x.week);
    const weights = weeks.map(week => recencyWeight(week, cutoffWeek, HALF_LIFE));
    const weightSum = weights.reduce((a, b) => a + b, 0);
    const weightedMean = weightSum
      ? values.reduce((sum, value, i) => sum + value * weights[i], 0) / weightSum
      : mean(values);
    const last5Games = games.slice(-5);
    const last5 = last5Games.map(game => valueByGame.has(game.game_id) ? valueByGame.get(game.game_id) : null);
    const recentValues = last5.filter(value => value != null);
    const last5Complete = last5Games.length === 5 && recentValues.length === 5;
    const recentMean = mean(recentValues);
    const seasonMean = mean(values);
    const slope = last5Complete ? linregSlope(recentValues) : null;
    player.tendencies.longest_reception = {
      n: values.length, mean: +seasonMean.toFixed(2), weightedMean: +weightedMean.toFixed(2),
      median: +median(values).toFixed(2), low: Math.min(...values), high: Math.max(...values),
      last5, last5N: recentValues.length, last5AppearanceN: last5Games.length, last5Complete,
      fullGameValues: games.map(game => valueByGame.has(game.game_id) ? valueByGame.get(game.game_id) : null),
      last5Mean: recentMean != null ? +recentMean.toFixed(2) : null,
      last5vsSeason: seasonMean && recentMean != null ? +((recentMean - seasonMean) / seasonMean).toFixed(3) : null,
      trend: last5Complete ? trendLabel(slope, seasonMean) : 'unknown',
      slope: slope != null ? +slope.toFixed(3) : null,
      roleChange: player.roleChange,
      recentSnapShare: player.tendencies.snap_share?.recentMean ?? player.tendencies.snap_share?.weightedMean ?? null,
      earlierSnapShare: player.tendencies.snap_share?.weightedMean ?? null,
    };
  }
  return players;
}

function buildLongestPlayTendencies({ players, pbp, cutoffWeek }) {
  const rush = new Map(), pass = new Map();
  const rushCounts = new Map(), completionCounts = new Map();
  const rushYardCounts = new Map(), completionYardCounts = new Map();
  const rushUnknownNoPlayCounts = new Map();
  const pbpGameIds = new Set((pbp || []).map(play => String(play?.game_id || '')).filter(Boolean));
  for (const play of pbp || []) {
    if (!play || Number(play.week) > cutoffWeek || !play.game_id) continue;
    const isKneel = Number(play.qb_kneel) === 1 || play.play_type === 'qb_kneel';
    const runner = play.runner_player_id || play.rusher_player_id || (isKneel ? play.passer_player_id : null);
    const hasRushAttemptFlag = play.rush_attempt != null && play.rush_attempt !== '';
    const isTwoPointAttempt = Number(play.two_point_attempt) === 1;
    const isRushAttempt = isKneel || (!isTwoPointAttempt && (hasRushAttemptFlag
      ? Number(play.rush_attempt) === 1 : play.play_type === 'run'));
    const noPlayStatus = normalizeNoPlayStatus(play.no_play);
    if (noPlayStatus === 1 || play.play_type === 'no_play') continue;
    if (runner && isRushAttempt) {
      const key = `${runner}|${play.game_id}`;
      rushCounts.set(key, (rushCounts.get(key) || 0) + 1);
      if (noPlayStatus == null) {
        rushUnknownNoPlayCounts.set(key, (rushUnknownNoPlayCounts.get(key) || 0) + 1);
      }
      const yards = play.yards_gained;
      if (yards != null && yards !== '' && Number.isFinite(Number(yards))) {
        rushYardCounts.set(key, (rushYardCounts.get(key) || 0) + 1);
        rush.set(key, Math.max(rush.get(key) ?? -Infinity, Number(yards)));
      }
    }
    const passer = play.passer_player_id;
    if (passer && Number(play.complete_pass) === 1) {
      const key = `${passer}|${play.game_id}`;
      completionCounts.set(key, (completionCounts.get(key) || 0) + 1);
      const yards = play.yards_gained;
      if (yards != null && yards !== '' && Number.isFinite(Number(yards))) {
        completionYardCounts.set(key, (completionYardCounts.get(key) || 0) + 1);
        pass.set(key, Math.max(pass.get(key) ?? -Infinity, Number(yards)));
      }
    }
  }

  const make = (map, counts, yardCounts, games, id, sourceStat, unknownNoPlayCounts = null) => {
    const valueByGame = new Map(), verifiedValueByGame = new Map();
    const observations = games.map(game => {
      const key = `${id}|${game.game_id}`;
      const expected = game.stats?.[sourceStat];
      const observed = counts.get(key) || 0;
      const knownYards = yardCounts.get(key) || 0;
      if (expected == null || expected === '' || !Number.isFinite(Number(expected))) return null;
      if (Number(expected) === 0 && observed === 0) {
        if (!pbpGameIds.has(String(game.game_id))) return null;
        valueByGame.set(game.game_id, 0);
        verifiedValueByGame.set(game.game_id, 0);
        return { week: Number(game.week), value: 0 };
      }
      if (Number(expected) > 0 && observed === Number(expected) && knownYards === Number(expected) && map.has(key)) {
        const value = map.get(key);
        valueByGame.set(game.game_id, value);
        if (!unknownNoPlayCounts || (unknownNoPlayCounts.get(key) || 0) === 0) {
          verifiedValueByGame.set(game.game_id, value);
        }
        return { week: Number(game.week), value };
      }
      return null;
    }).filter(Boolean);
    if (!observations.length) return null;
    const series = observations.map(x => x.value);
    const weeks = observations.map(x => x.week);
    const weights = weeks.map(w => recencyWeight(w, cutoffWeek, HALF_LIFE));
    const total = weights.reduce((a,b) => a+b, 0);
    const avg = mean(series);
    const weighted = total ? series.reduce((a,v,i) => a+v*weights[i],0)/total : avg;
    const last5Games = games.slice(-5);
    const last5 = last5Games.map(game => valueByGame.has(game.game_id) ? valueByGame.get(game.game_id) : null);
    const verifiedLast5 = last5Games
      .map(game => verifiedValueByGame.has(game.game_id) ? verifiedValueByGame.get(game.game_id) : null)
      .filter(value => value != null);
    const recentValues = last5.filter(value => value != null);
    const last5Complete = last5Games.length === 5 && recentValues.length === 5;
    const last5Mean = mean(recentValues);
    const slope = last5Complete ? linregSlope(recentValues) : null;
    const unverifiedNoPlayN = unknownNoPlayCounts
      ? games.filter(game => {
        const key = `${id}|${game.game_id}`;
        const expected = game.stats?.[sourceStat];
        return Number.isFinite(Number(expected)) && Number(expected) > 0
          && (counts.get(key) || 0) === Number(expected)
          && (yardCounts.get(key) || 0) === Number(expected)
          && (unknownNoPlayCounts.get(key) || 0) > 0;
      }).length : 0;
    return { n: series.length, mean: +avg.toFixed(2), weightedMean: +weighted.toFixed(2),
      median: +median(series).toFixed(2), low: Math.min(...series), high: Math.max(...series),
      last5, last5N: recentValues.length, last5AppearanceN: last5Games.length, last5Complete,
      last5Mean: last5Mean != null ? +last5Mean.toFixed(2) : null,
      last5vsSeason: avg && last5Mean != null ? +((last5Mean-avg)/avg).toFixed(3) : null,
      trend: last5Complete ? trendLabel(slope, avg) : 'unknown',
      slope: slope != null ? +slope.toFixed(3) : null, roleChange: false,
      verifiedN: verifiedValueByGame.size, unverifiedNoPlayN, verifiedLast5 };
  };

  for (const [id, player] of Object.entries(players || {})) {
    const games = player.fullGames || [];
    if (!games.length) continue;
    if (['QB','RB','WR','TE','FB'].includes(player.position)) {
      const tendency = make(rush, rushCounts, rushYardCounts, games, id, 'rush_attempts', rushUnknownNoPlayCounts);
      if (tendency) player.tendencies.longest_rush = tendency;
      else delete player.tendencies.longest_rush;
    }
    if (player.position === 'QB') {
      const tendency = make(pass, completionCounts, completionYardCounts, games, id, 'completions');
      if (tendency) {
        player.tendencies.longest_pass = tendency;
        player.tendencies.longest_completion = tendency;
      } else {
        delete player.tendencies.longest_pass;
        delete player.tendencies.longest_completion;
      }
    }
  }
  return players;
}

function buildSnapShareTendency({ snapsByGame, cutoffWeek, scheduleByGame = {} }) {
  const byPlayer = {};
  for (const gameId in snapsByGame) {
    for (const row of snapsByGame[gameId]) {
      const id = row.gsis_id || row.player_id;
      if (!id) continue;
      if (Number(row.week) > cutoffWeek) continue;
      if (!byPlayer[id]) byPlayer[id] = [];
      const position = String(row.position || '').toUpperCase();
      const rawShare = row.snap_share ?? (
        ['DL','LB','DB'].includes(position) ? row.defense_pct
          : ['K','P'].includes(position) ? row.st_pct : row.offense_pct
      ) ?? row.pct;
      const share = rawShare != null && rawShare !== '' && Number.isFinite(Number(rawShare))
        ? Number(rawShare) : null;
      byPlayer[id].push({ game_id: gameId, week: row.week, share });
    }
  }
  const out = {};
  for (const id in byPlayer) {
    const rows = byPlayer[id].sort((a, b) => chronologicalGameCompare(a, b, scheduleByGame));
    const knownRows = rows.filter(r => r.share != null);
    if (!knownRows.length) continue;
    const vals = knownRows.map(r => r.share);
    const weeks = knownRows.map(r => r.week);
    const ws = weeks.map(w => recencyWeight(w, cutoffWeek, HALF_LIFE));
    const wSum = ws.reduce((a, b) => a + b, 0);
    const wMean = wSum ? vals.reduce((a, v, i) => a + v * ws[i], 0) / wSum : mean(vals);
    const last5Rows = rows.slice(-5);
    const last5 = last5Rows.map(r => r.share);
    const last5Known = last5.filter(value => value != null);
    const recentRows = rows.slice(-3);
    const recentKnown = recentRows.filter(r => r.share != null).map(r => r.share);
    const earlierKnown = rows.slice(0, -3).filter(r => r.share != null).map(r => r.share);
    out[id] = {
      n: vals.length, appearanceN: rows.length, weightedMean: +wMean.toFixed(3),
      last5, last5N: last5Known.length, last5AppearanceN: last5Rows.length,
      last5Mean: last5Known.length ? +mean(last5Known).toFixed(3) : null,
      last5Complete: last5Rows.length === 5 && last5Known.length === 5,
      recentMean: recentRows.length === 3 && recentKnown.length === 3 ? +mean(recentKnown).toFixed(3) : null,
      recentN: recentKnown.length, recentAppearanceN: recentRows.length,
      earlierMean: earlierKnown.length >= 2 ? +mean(earlierKnown).toFixed(3) : null,
    };
  }
  return out;
}

function buildPlayerTdByType({ stats, cutoffWeek, scheduleByGame = {} }) {
  const byPlayer = {};
  for (const s of stats) {
    if (s.week > cutoffWeek) continue;
    if (!byPlayer[s.gsis_id]) byPlayer[s.gsis_id] = { games: [] };
    byPlayer[s.gsis_id].games.push(s);
  }
  const out = {};
  for (const id in byPlayer) {
    const g = byPlayer[id].games.sort((a, b) => chronologicalGameCompare(a, b, scheduleByGame));
    const build = (key) => {
      const rows = g.filter(r => r.stats[key] != null);
      if (!rows.length) return null;
      const vals = rows.map(r => r.stats[key] ?? 0);
      const wks = rows.map(r => r.week);
      const ws = wks.map(w => recencyWeight(w, cutoffWeek, HALF_LIFE));
      const wSum = ws.reduce((a, b) => a + b, 0);
      const wMean = wSum ? vals.reduce((a, v, i) => a + v * ws[i], 0) / wSum : mean(vals);
      return { n: vals.length, mean: +mean(vals).toFixed(3), weightedMean: +wMean.toFixed(3), last5: vals.slice(-5), last5Mean: +mean(vals.slice(-5)).toFixed(3) };
    };
    out[id] = { rush: build('rushing_tds'), pass: build('receiving_tds') };
  }
  return out;
}

function buildLeagueAvg({ tdDefense, teamTendency, redZone, players }) {
  const out = {};
  for (const pos in tdDefense) {
    out[pos] = out[pos] || {};
    for (const type in tdDefense[pos]) {
      const vals = Object.values(tdDefense[pos][type]).map(x => x.last5PerGame);
      out[pos][type] = { last5PerGame: vals.reduce((a, b) => a + b, 0) / (vals.length || 1) };
    }
  }
  if (redZone && players) {
    const byPos = {};
    for (const id in redZone) {
      const p = players[id];
      if (!p) continue;
      if (!byPos[p.position]) byPos[p.position] = { carries: [], targets: [] };
      byPos[p.position].carries.push(redZone[id].rzCarryShare || 0);
      byPos[p.position].targets.push(redZone[id].rzTargetShare || 0);
    }
    for (const pos in byPos) {
      out[pos] = out[pos] || {};
      out[pos].rzCarryShare = byPos[pos].carries.reduce((a, b) => a + b, 0) / (byPos[pos].carries.length || 1);
      out[pos].rzTargetShare = byPos[pos].targets.reduce((a, b) => a + b, 0) / (byPos[pos].targets.length || 1);
    }
  }
  const ts = Object.values(teamTendency);
  out.team = { rushShare: ts.reduce((a, t) => a + t.rushShare, 0) / (ts.length || 1), passShare: ts.reduce((a, t) => a + t.passShare, 0) / (ts.length || 1) };
  return out;
}

function newPropTrust() { return {}; }
function updatePropTrust(trust, stat, predictedProb, hit) {
  const t = trust[stat] || { n: 0, hits: 0, sumPredictedProb: 0, sumActual: 0 };
  t.n += 1; t.hits += hit ? 1 : 0;
  t.sumPredictedProb += predictedProb; t.sumActual += hit ? 1 : 0;
  t.trust = +((t.hits + TRUST_STRENGTH * TRUST_PRIOR) / (t.n + TRUST_STRENGTH)).toFixed(3);
  t.calibration = +((t.sumPredictedProb - t.sumActual) / t.n).toFixed(3);
  trust[stat] = t;
  return trust;
}

function buildStudy(input) {
  const { stats, snapsByGame, scheduleByGame, currentWeek, cutoffWeek, pbp, playersPos } = input;
  const cut = cutoffWeek != null ? cutoffWeek : currentWeek;
  const defenseRanks = buildDefenseRanks({ stats, scheduleByGame, cutoffWeek: cut, pbp, playersPos });
  const players = buildPlayerTendencies({ stats, snapsByGame, scheduleByGame, cutoffWeek: cut });

  const snapShares = buildSnapShareTendency({ snapsByGame, cutoffWeek: cut, scheduleByGame });
  for (const id in players) if (snapShares[id]) players[id].tendencies.snap_share = snapShares[id];
  buildLongestReceptionTendencies({ players, pbp, cutoffWeek: cut });
  buildLongestPlayTendencies({ players, pbp, cutoffWeek: cut });

  const byType = buildPlayerTdByType({ stats, cutoffWeek: cut, scheduleByGame });
  for (const id in players) {
    if (players[id].tendencies.anytime_td && byType[id]) players[id].tendencies.anytime_td.byType = byType[id];
  }

  for (const id in players) {
    const p = players[id];
    for (const stat in p.tendencies) {
      if (stat === 'snap_share' || !p.fullGames) continue;
      const buckets = { top8: [], mid: [], bot8: [] };
      for (const g of p.fullGames) {
        const v = g.stats[stat];
        const rank = defenseRanks[p.position]?.[stat]?.[g.opponent]?.rank;
        if (rank == null || v == null) continue;
        if (rank <= 8) buckets.top8.push(v);
        else if (rank >= 24) buckets.bot8.push(v);
        else buckets.mid.push(v);
      }
      p.tendencies[stat].vsBuckets = {
        top8: { n: buckets.top8.length, mean: mean(buckets.top8) != null ? +mean(buckets.top8).toFixed(2) : null },
        mid: { n: buckets.mid.length, mean: mean(buckets.mid) != null ? +mean(buckets.mid).toFixed(2) : null },
        bot8: { n: buckets.bot8.length, mean: mean(buckets.bot8) != null ? +mean(buckets.bot8).toFixed(2) : null },
      };
    }
  }

  let tdDefense = null, teamTendency = null, redZone = null, leagueAvg = null;
  if (pbp && playersPos) {
    tdDefense = TdCtx.buildTdDefense({ pbp, playersPos, currentWeek: cut });
    teamTendency = TdCtx.buildTeamTdTendency({ pbp, playersPos, currentWeek: cut });
    redZone = TdCtx.buildRedZoneUsage({ pbp, currentWeek: cut });
    leagueAvg = buildLeagueAvg({ tdDefense, teamTendency, redZone, players });
  }

  return { builtAt: new Date().toISOString(), currentWeek, cutoffWeek: cut, players, defenseRanks, tdDefense, teamTendency, redZone, leagueAvg, propTrust: newPropTrust(), lessons: [] };
}


function selectPregameGames({ targetGame, scheduleByGame }) {
  if (!targetGame?.game_id) throw new Error('A target game with game_id is required for a pregame cutoff.');
  const targetKickoffMs = Date.parse(targetGame.kickoff_iso || '');
  if (!Number.isFinite(targetKickoffMs)) throw new Error(`Target game ${targetGame.game_id} has no valid kickoff timestamp.`);
  const targetWeek = Number(targetGame.week);
  if (!Number.isFinite(targetWeek)) throw new Error(`Target game ${targetGame.game_id} has no valid week.`);
  // Weeks 11–14 are the frozen-method holdout. Their information set remains
  // capped at Week 10, regardless of earlier kickoffs within the holdout weeks.
  const holdoutApplied = targetWeek >= 11 && targetWeek <= 14;
  const cutoffWeek = holdoutApplied ? 10 : targetWeek;
  const eligibleGames = Object.values(scheduleByGame || {}).filter(game => {
    if (!game?.game_id || String(game.game_id) === String(targetGame.game_id)) return false;
    if (String(game.season_type || game.game_type || 'REG').toUpperCase() !== 'REG') return false;
    const week = Number(game.week);
    if (!Number.isFinite(week) || week > cutoffWeek) return false;
    const kickoffMs = Date.parse(game.kickoff_iso || '');
    if (!Number.isFinite(kickoffMs) || kickoffMs >= targetKickoffMs) return false;
    // A kickoff before the target is not enough: the prior game must be final.
    if (game.home_score == null || game.home_score === '' || game.away_score == null || game.away_score === '') return false;
    return true;
  }).sort((a, b) => Date.parse(a.kickoff_iso) - Date.parse(b.kickoff_iso)
    || String(a.game_id).localeCompare(String(b.game_id)));
  return {
    targetGameId: String(targetGame.game_id), targetWeek,
    targetKickoffIso: new Date(targetKickoffMs).toISOString(),
    cutoffWeek, holdoutApplied, eligibleGames,
    eligibleGameIds: eligibleGames.map(game => String(game.game_id)),
    excludedSameWeekFutureGames: Object.values(scheduleByGame || {}).filter(game =>
      String(game?.game_id) !== String(targetGame.game_id) && Number(game?.week) === targetWeek
      && Number.isFinite(Date.parse(game.kickoff_iso || '')) && Date.parse(game.kickoff_iso) >= targetKickoffMs
    ).map(game => String(game.game_id)),
  };
}

function buildTargetGameStudy({ targetGame, scheduleByGame, stats, snapsByGame, pbp }) {
  const cutoff = selectPregameGames({ targetGame, scheduleByGame });
  const { targetWeek, cutoffWeek, holdoutApplied, eligibleGames, eligibleGameIds } = cutoff;
  const eligibleSet = new Set(eligibleGameIds);
  const eligibleStats = (stats || []).filter(row => eligibleSet.has(String(row.game_id)));
  const eligiblePbp = (pbp || []).filter(row => eligibleSet.has(String(row.game_id)));
  // Position labels for historical PBP interpretation must come from the
  // eligible pregame information set, not the latest roster in the full season.
  const eligiblePlayersPos = {};
  const kickoffByGame = new Map(eligibleGames.map(game => [String(game.game_id), Date.parse(game.kickoff_iso)]));
  for (const row of eligibleStats.slice().sort((a, b) =>
    (kickoffByGame.get(String(a.game_id)) || 0) - (kickoffByGame.get(String(b.game_id)) || 0))) {
    if (row.gsis_id && row.position) eligiblePlayersPos[String(row.gsis_id)] = String(row.position).toUpperCase();
  }
  const eligibleSnapsByGame = {};
  for (const gameId of eligibleGameIds) {
    if (snapsByGame?.[gameId]) eligibleSnapsByGame[gameId] = snapsByGame[gameId];
  }
  const eligibleScheduleByGame = Object.fromEntries(eligibleGames.map(game => [game.game_id, game]));
  const study = buildStudy({
    stats: eligibleStats, snapsByGame: eligibleSnapsByGame,
    scheduleByGame: eligibleScheduleByGame, currentWeek: targetWeek,
    cutoffWeek, pbp: eligiblePbp, playersPos: eligiblePlayersPos,
  });
  study.pregameCutoff = {
    policy: 'completed_regular_season_games_strictly_before_target_kickoff',
    targetGameId: cutoff.targetGameId, targetKickoffIso: cutoff.targetKickoffIso,
    cutoffWeek, holdoutApplied, eligibleGameIds, eligibleGameCount: eligibleGameIds.length,
    excludedSameWeekFutureGames: cutoff.excludedSameWeekFutureGames,
    builtAt: study.builtAt,
  };
  return { study, eligibleGameIds, eligibleGames, stats: eligibleStats, pbp: eligiblePbp,
    snapsByGame: eligibleSnapsByGame, scheduleByGame: eligibleScheduleByGame, playersPos: eligiblePlayersPos };
}

function loadStudy() { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { return null; } }
function saveStudy(s) { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); }

module.exports = { buildStudy, buildTargetGameStudy, selectPregameGames, loadStudy, saveStudy, buildDefenseRanks, buildPlayerTendencies, buildLongestReceptionTendencies, buildLongestPlayTendencies, buildSnapShareTendency, buildPlayerTdByType, buildLeagueAvg, updatePropTrust, newPropTrust, recencyWeight, mean, median, linregSlope, trendLabel, HALF_LIFE, HALF_LIFE_ROLE, SHRINK_K, ROLE_DELTA, TRUST_PRIOR, TRUST_STRENGTH };
