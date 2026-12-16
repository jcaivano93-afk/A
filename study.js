'use strict';
const fs = require('fs');
const path = require('path');
const TdCtx = require('./td-context');

const STATE_FILE = path.join(__dirname, 'study-state.json');
const HALF_LIFE = 6, HALF_LIFE_ROLE = 3, SHRINK_K = 5, ROLE_DELTA = 0.20, TRUST_PRIOR = 0.5, TRUST_STRENGTH = 4, TREND_REL = 0.05;

function recencyWeight(week, currentWeek, halfLife) {
  const d = Math.max(0, currentWeek - week);
  return Math.pow(0.5, d / (halfLife || HALF_LIFE));
}
function mean(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }
function median(a) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function linregSlope(vals) { const n = vals.length; if (n < 2) return 0; const xm = (n - 1) / 2; const ym = mean(vals); let num = 0, den = 0; for (let i = 0; i < n; i++) { num += (i - xm) * (vals[i] - ym); den += (i - xm) ** 2; } return den ? num / den : 0; }
function trendLabel(slope, ym) { if (ym == null || ym === 0) return 'steady'; const rel = slope / Math.abs(ym); if (rel > TREND_REL) return 'up'; if (rel < -TREND_REL) return 'down'; return 'steady'; }
function otherTeam(scheduleByGame, game_id, team) { const g = scheduleByGame[game_id]; if (!g) return null; if (g.home_team === team) return g.away_team; if (g.away_team === team) return g.home_team; return null; }

function buildDefenseRanks({ stats, scheduleByGame, cutoffWeek }) {
  const buckets = {};
  for (const s of stats) {
    if (s.week > cutoffWeek) continue;
    const defTeam = otherTeam(scheduleByGame, s.game_id, s.team);
    if (!defTeam) continue;
    for (const stat of Object.keys(s.stats || {})) {
      const v = s.stats[stat];
      if (v == null) continue;
      if (!buckets[s.position]) buckets[s.position] = {};
      if (!buckets[s.position][stat]) buckets[s.position][stat] = {};
      if (!buckets[s.position][stat][defTeam]) buckets[s.position][stat][defTeam] = { values: [], weeks: [] };
      buckets[s.position][stat][defTeam].values.push(v);
      buckets[s.position][stat][defTeam].weeks.push(s.week);
    }
  }
  const ranks = {};
  for (const pos in buckets) {
    ranks[pos] = {};
    for (const stat in buckets[pos]) {
      ranks[pos][stat] = {};
      const teams = Object.keys(buckets[pos][stat]);
      const rows = teams.map(t => {
        const b = buckets[pos][stat][t];
        const last5 = b.weeks.map((w, i) => ({ w, v: b.values[i] })).filter(x => x.w > cutoffWeek - 5).map(x => x.v);
        return { team: t, mean: mean(b.values), n: b.values.length, last5Mean: mean(last5) };
      });
      rows.sort((a, b) => a.mean - b.mean);
      rows.forEach((r, i) => {
        ranks[pos][stat][r.team] = { rank: i + 1, allowed: +r.mean.toFixed(2), last5Allowed: r.last5Mean != null ? +r.last5Mean.toFixed(2) : null, n: r.n };
      });
    }
  }
  return ranks;
}

function buildPlayerTendencies({ stats, snapsByGame, scheduleByGame, cutoffWeek }) {
  const byPlayer = {};
  for (const s of stats) {
    if (s.week > cutoffWeek) continue;
    if (!byPlayer[s.gsis_id]) byPlayer[s.gsis_id] = { gsis_id: s.gsis_id, position: s.position, team: s.team, games: [] };
    byPlayer[s.gsis_id].games.push(s);
  }
  const out = {};
  for (const id in byPlayer) {
    const p = byPlayer[id];
    p.games.sort((a, b) => a.week - b.week);
    let roleChange = false, recentSnap = null, earlierSnap = null;
    const snapPairs = p.games.map(g => {
      const arr = snapsByGame[g.game_id] || [];
      const r = arr.find(x => x.gsis_id === id);
      return r ? r.snap_share : null;
    }).filter(x => x != null);
    if (snapPairs.length >= 5) {
      recentSnap = mean(snapPairs.slice(-3));
      earlierSnap = mean(snapPairs.slice(0, -3));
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
      const last5 = values.slice(-5);
      const slope = linregSlope(last5);
      tendencies[stat] = {
        n: values.length, mean: +rawMean.toFixed(2), weightedMean: +wMean.toFixed(2),
        median: +median(values).toFixed(2), low: Math.min(...values), high: Math.max(...values),
        last5, last5Mean: +mean(last5).toFixed(2),
        last5vsSeason: rawMean ? +((mean(last5) - rawMean) / rawMean).toFixed(3) : null,
        trend: trendLabel(slope, rawMean), slope: +slope.toFixed(3),
        roleChange, recentSnapShare: recentSnap, earlierSnapShare: earlierSnap,
      };
    }
    out[id] = {
      position: p.position, team: p.team, nGames: p.games.length, roleChange, tendencies,
      recentGames: p.games.slice(-5).map(g => ({ week: g.week, opponent: otherTeam(scheduleByGame, g.game_id, g.team), stats: g.stats })),
      fullGames: p.games.map(g => ({ week: g.week, opponent: otherTeam(scheduleByGame, g.game_id, g.team), stats: g.stats })),
    };
  }
  return out;
}

function buildSnapShareTendency({ snapsByGame, cutoffWeek }) {
  const byPlayer = {};
  for (const gameId in snapsByGame) {
    for (const row of snapsByGame[gameId]) {
      const id = row.gsis_id || row.player_id;
      if (!id) continue;
      if (!byPlayer[id]) byPlayer[id] = [];
      byPlayer[id].push({ week: row.week, share: row.snap_share ?? row.offense_pct ?? row.pct ?? 0 });
    }
  }
  const out = {};
  for (const id in byPlayer) {
    const rows = byPlayer[id].sort((a, b) => a.week - b.week);
    if (!rows.length) continue;
    const vals = rows.map(r => r.share);
    const weeks = rows.map(r => r.week);
    const ws = weeks.map(w => recencyWeight(w, cutoffWeek, HALF_LIFE));
    const wSum = ws.reduce((a, b) => a + b, 0);
    const wMean = wSum ? vals.reduce((a, v, i) => a + v * ws[i], 0) / wSum : mean(vals);
    out[id] = { n: vals.length, weightedMean: +wMean.toFixed(3), last5Mean: +mean(vals.slice(-5)).toFixed(3), recentMean: +mean(vals.slice(-3)).toFixed(3) };
  }
  return out;
}

function buildPlayerTdByType({ stats, cutoffWeek }) {
  const byPlayer = {};
  for (const s of stats) {
    if (s.week > cutoffWeek) continue;
    if (!byPlayer[s.gsis_id]) byPlayer[s.gsis_id] = { games: [] };
    byPlayer[s.gsis_id].games.push(s);
  }
  const out = {};
  for (const id in byPlayer) {
    const g = byPlayer[id].games.sort((a, b) => a.week - b.week);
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
  const defenseRanks = buildDefenseRanks({ stats, scheduleByGame, cutoffWeek: cut });
  const players = buildPlayerTendencies({ stats, snapsByGame, scheduleByGame, cutoffWeek: cut });

  const snapShares = buildSnapShareTendency({ snapsByGame, cutoffWeek: cut });
  for (const id in players) if (snapShares[id]) players[id].tendencies.snap_share = snapShares[id];

  const byType = buildPlayerTdByType({ stats, cutoffWeek: cut });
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

function loadStudy() { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { return null; } }
function saveStudy(s) { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); }

module.exports = { buildStudy, loadStudy, saveStudy, buildDefenseRanks, buildPlayerTendencies, buildSnapShareTendency, buildPlayerTdByType, buildLeagueAvg, updatePropTrust, newPropTrust, recencyWeight, mean, median, linregSlope, trendLabel, HALF_LIFE, HALF_LIFE_ROLE, SHRINK_K, ROLE_DELTA, TRUST_PRIOR, TRUST_STRENGTH };
