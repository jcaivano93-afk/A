'use strict';
function scoringPosGroup(row, playersPos) {
  const scorer = row.runner_player_id || row.receiver_player_id || row.passer_player_id, pos = playersPos[scorer];
  if (pos === 'QB') return 'QB'; if (pos === 'RB' || pos === 'FB') return 'RB'; if (pos === 'WR') return 'WR'; if (pos === 'TE') return 'TE'; return 'OTHER';
}
function tdType(row) { if (row.rush_touchdown === 1) return 'rush'; if (row.pass_touchdown === 1) return 'pass'; return null; }
function buildTdDefense({ pbp, playersPos, currentWeek }) {
  const buckets = {};
  for (const p of pbp) {
    if (p.season_type !== 'REG' || p.touchdown !== 1) continue;
    const type = tdType(p); if (!type) continue;
    const pos = scoringPosGroup(p, playersPos); if (pos === 'OTHER') continue;
    const defTeam = p.defteam; if (!defTeam) continue;
    if (!buckets[defTeam]) buckets[defTeam] = {};
    if (!buckets[defTeam][pos]) buckets[defTeam][pos] = { rush: {}, pass: {} };
    const wk = p.week; buckets[defTeam][pos][type][wk] = (buckets[defTeam][pos][type][wk] || 0) + 1;
  }
  const flat = {};
  for (const def in buckets) for (const pos in buckets[def]) for (const type in buckets[def][pos]) {
    const byWeek = buckets[def][pos][type], all = Object.values(byWeek), season = all.reduce((a, b) => a + b, 0);
    const last5 = Object.entries(byWeek).filter(([w]) => Number(w) > currentWeek - 5).reduce((a, [, v]) => a + v, 0);
    if (!flat[pos]) flat[pos] = {}; if (!flat[pos][type]) flat[pos][type] = {};
    flat[pos][type][def] = { season, last5, seasonAvg: season / Math.max(1, currentWeek) };
  }
  const ranked = {};
  for (const pos in flat) {
    ranked[pos] = {};
    for (const type in flat[pos]) {
      ranked[pos][type] = {};
      const rows = Object.entries(flat[pos][type]).map(([t, v]) => ({ team: t, ...v })).sort((a, b) => a.seasonAvg - b.seasonAvg);
      rows.forEach((r, i) => { ranked[pos][type][r.team] = { rank: i + 1, seasonAllowed: r.season, seasonPerGame: +r.seasonAvg.toFixed(2), last5Allowed: r.last5, last5PerGame: +(r.last5 / 5).toFixed(2) }; });
    }
  }
  return ranked;
}
function buildTeamTdTendency({ pbp, playersPos, currentWeek }) {
  const out = {};
  for (const p of pbp) {
    if (p.season_type !== 'REG' || p.touchdown !== 1) continue;
    const type = tdType(p); if (!type) continue;
    const pos = scoringPosGroup(p, playersPos); if (pos === 'OTHER') continue;
    const team = p.posteam;
    if (!out[team]) out[team] = { total: 0, rush: 0, pass: 0, byPos: {} };
    out[team].total++; out[team][type]++;
    if (!out[team].byPos[pos]) out[team].byPos[pos] = { rush: 0, pass: 0 };
    out[team].byPos[pos][type]++;
  }
  for (const t in out) { const o = out[t]; o.rushShare = o.total ? +(o.rush / o.total).toFixed(3) : 0; o.passShare = o.total ? +(o.pass / o.total).toFixed(3) : 0; }
  return out;
}
function buildRedZoneUsage({ pbp, currentWeek }) {
  const carries = {}, targets = {}, teamRz = {};
  for (const p of pbp) {
    if (p.season_type !== 'REG' || p.yardline_100 == null || p.yardline_100 > 20) continue;
    const team = p.posteam; if (!teamRz[team]) teamRz[team] = { carries: 0, targets: 0 };
    if (p.play_type === 'run') { const id = p.runner_player_id; if (id) { if (!carries[id]) carries[id] = { total: 0, team }; carries[id].total++; teamRz[team].carries++; } }
    else if (p.play_type === 'pass') { const id = p.receiver_player_id; if (id) { if (!targets[id]) targets[id] = { total: 0, team }; targets[id].total++; teamRz[team].targets++; } }
  }
  const usage = {};
  for (const id in carries) { const c = carries[id]; usage[id] = usage[id] || { team: c.team, rzCarryShare: 0, rzTargetShare: 0 }; usage[id].rzCarryShare = +(c.total / (teamRz[c.team].carries || 1)).toFixed(3); }
  for (const id in targets) { const t = targets[id]; usage[id] = usage[id] || { team: t.team, rzCarryShare: 0, rzTargetShare: 0 }; usage[id].rzTargetShare = +(t.total / (teamRz[t.team].targets || 1)).toFixed(3); }
  return usage;
}
function anytimeTdChanceV2({ player, tendency, tdDefense, teamTendency, redZone, opponentTeam, playerTeam, leagueAvg }) {
  const pos = player.position, baseRush = tendency.byType?.rush?.weightedMean ?? 0, basePass = tendency.byType?.pass?.weightedMean ?? 0;
  const oppRush = tdDefense[pos]?.rush?.[opponentTeam], oppPass = tdDefense[pos]?.pass?.[opponentTeam];
  const lgRush = leagueAvg[pos]?.rush?.last5PerGame ?? 0.5, lgPass = leagueAvg[pos]?.pass?.last5PerGame ?? 0.5;
  const rushFactor = oppRush && lgRush ? Math.max(0.5, Math.min(2.0, oppRush.last5PerGame / lgRush)) : 1.0;
  const passFactor = oppPass && lgPass ? Math.max(0.5, Math.min(2.0, oppPass.last5PerGame / lgPass)) : 1.0;
  const rz = redZone[player.gsis_id], rzCarry = rz?.rzCarryShare ?? 0, rzTarget = rz?.rzTargetShare ?? 0;
  const lgRzCarry = leagueAvg[pos]?.rzCarryShare ?? 0.15, lgRzTarget = leagueAvg[pos]?.rzTargetShare ?? 0.15;
  const rzCarryFactor = lgRzCarry ? Math.max(0.5, Math.min(2.0, rzCarry / lgRzCarry)) : 1.0;
  const rzTargetFactor = lgRzTarget ? Math.max(0.5, Math.min(2.0, rzTarget / lgRzTarget)) : 1.0;
  const tt = teamTendency[playerTeam], teamRush = tt?.rushShare ?? 0.5, teamPass = tt?.passShare ?? 0.5;
  const lgRushShare = leagueAvg.team?.rushShare ?? 0.5, lgPassShare = leagueAvg.team?.passShare ?? 0.5;
  const teamRushFactor = lgRushShare ? Math.max(0.7, Math.min(1.4, teamRush / lgRushShare)) : 1.0;
  const teamPassFactor = lgPassShare ? Math.max(0.7, Math.min(1.4, teamPass / lgPassShare)) : 1.0;
  const expRush = baseRush * rushFactor * rzCarryFactor * teamRushFactor, expPass = basePass * passFactor * rzTargetFactor * teamPassFactor;
  const lambda = Math.max(0.01, expRush + expPass);
  return { chance: +Math.max(0.02, Math.min(0.98, 1 - Math.exp(-lambda))).toFixed(3), lambda: +lambda.toFixed(3),
    breakdown: { baseRush, basePass, rushFactor: +rushFactor.toFixed(2), passFactor: +passFactor.toFixed(2), rzCarryFactor: +rzCarryFactor.toFixed(2), rzTargetFactor: +rzTargetFactor.toFixed(2), teamRushFactor: +teamRushFactor.toFixed(2), teamPassFactor: +teamPassFactor.toFixed(2), expRush: +expRush.toFixed(3), expPass: +expPass.toFixed(3) } };
}
module.exports = { scoringPosGroup, tdType, buildTdDefense, buildTeamTdTendency, buildRedZoneUsage, anytimeTdChanceV2 };
