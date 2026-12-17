'use strict';
function isKnownNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}
function median(a) { const values = (a || []).filter(isKnownNumber).map(Number); if (!values.length) return null; const s = values.sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function buildAllProps({ player, sp, pick, study }) {
  const PROP_MAP = {
    QB: ['passing_yards','passing_tds','pass_rush_yards','interceptions','longest_pass','rushing_yards','rushing_tds','longest_rush','rush_attempts','anytime_td'],
    RB: ['rushing_yards','rushing_tds','longest_rush','rush_attempts','receiving_yards','receiving_tds','rush_rec_yards','receptions','targets','longest_reception','anytime_td'],
    WR: ['receiving_yards','receiving_tds','receptions','targets','longest_reception','anytime_td'],
    TE: ['receiving_yards','receiving_tds','receptions','targets','longest_reception','anytime_td'],
    FB: ['rushing_yards','rushing_tds','longest_rush','rush_attempts','receiving_yards','receiving_tds','rush_rec_yards','receptions','targets','longest_reception','anytime_td'],
    K: ['fg_made','fg_attempts','xp_made','xp_attempts'], DL: ['sacks'], DE: ['sacks'], DT: ['sacks'], OLB: ['sacks'], LB: ['sacks'], DB: ['sacks'],
  };
  const props = PROP_MAP[sp.position] || [];
  const out = [];
  for (const prop of props) {
    const t = sp.tendencies[prop]; if (!t) continue;
    const last5 = t.last5 || [];
    const knownLast5 = last5.filter(isKnownNumber).map(Number);
    const med = median(knownLast5);
    const usual = prop === 'anytime_td' ? 0.5 : (med == null ? null : Math.ceil(med * 2) / 2);
    const hitRate = knownLast5.length && usual != null
      ? +(knownLast5.filter(v => v > usual).length / knownLast5.length).toFixed(2) : null;
    const P = require('./picks');
    let chance = null;
    if (prop === 'anytime_td' && knownLast5.length) chance = pick.tdModel === 'v2' && pick.tdBreakdown ? pick.chance : P.anytimeTdChance(t);
    else if (usual != null) {
      const raw = P.rawChanceOver(prop, usual, t);
      chance = P.blendWithTrust(raw, study.propTrust, prop);
    }
    out.push({ prop, usual, projection: t.weightedMean, chance: chance == null ? null : +chance.toFixed(3),
      label: chance == null ? P.labelFor(null) : P.labelFor(chance), last5, last5Mean: t.last5Mean,
      mean: t.mean, median: t.median, low: t.low, high: t.high, hitRate, n: t.n,
      last5N: t.last5N ?? knownLast5.length, last5AppearanceN: t.last5AppearanceN ?? last5.length,
      trend: t.trend, roleChange: t.roleChange });
  }
  return out;
}
function buildMatchup({ study, pick, gameId, pbpByGame, ftnByGame, players }) {
  const sp = study.players[pick.player.gsis_id]; if (!sp) return null;
  const tendency = sp.tendencies[pick.prop] || {};
  const opponentTeam = pick.opponentTeam || null;
  const form = { last5: tendency.last5 || [], last5Mean: tendency.last5Mean, seasonMean: tendency.mean, delta: tendency.mean && tendency.last5Mean != null ? +(((tendency.last5Mean - tendency.mean) / tendency.mean) * 100).toFixed(1) : null, trend: tendency.trend, slope: tendency.slope, roleChange: tendency.roleChange, snapShare: sp.tendencies.snap_share || null, vsBuckets: tendency.vsBuckets || null };
  const defenseRank = study.defenseRanks?.[sp.position]?.[pick.prop]?.[opponentTeam];
  const opponent = { team: opponentTeam, allowedRank: defenseRank ? defenseRank.rank : null, allowedPerGame: defenseRank ? defenseRank.allowed : null, last5Allowed: defenseRank ? defenseRank.last5Allowed : null, tdSplit: pick.tdBreakdown ? { rushFactor: pick.tdBreakdown.rushFactor, passFactor: pick.tdBreakdown.passFactor, rzCarryFactor: pick.tdBreakdown.rzCarryFactor, rzTargetFactor: pick.tdBreakdown.rzTargetFactor } : null };
  const gameFtn = (ftnByGame && ftnByGame[gameId]) || [], gamePbp = (pbpByGame && pbpByGame[gameId]) || [];
  const targets = gamePbp.filter(p => p.pass_attempt === 1 && p.receiver_player_id === pick.player.gsis_id);
  const defenders = new Map(), schemes = new Set();
  for (const t of targets) {
    const f = gameFtn.find(x => x.play_id === t.play_id);
    if (f && f.coverage_scheme) schemes.add(f.coverage_scheme);
    if (f && f.defender_id) {
      const d = defenders.get(f.defender_id) || { id: f.defender_id, name: players[f.defender_id]?.display_name || f.defender_id, targets: 0, completions: 0, yardsAllowed: 0 };
      d.targets++; if (t.complete_pass === 1) { d.completions++; d.yardsAllowed += t.yards_gained || 0; }
      defenders.set(f.defender_id, d);
    }
  }
  const across = { confidence: defenders.size ? 'charted' : (schemes.size ? 'scheme-only' : 'none'), defenders: Array.from(defenders.values()), schemes: Array.from(schemes), note: defenders.size ? 'FTN charting.' : 'No charted defender attribution.' };
  const setup = { spread: pick.gameCtx?.spread ?? null, roof: pick.gameCtx?.roof ?? null, injuries: pick.injury || null };
  const allProps = buildAllProps({ player: pick.player, sp, pick, study });
  return { gameId, pick, form, opponent, across, setup, allProps };
}
function combineProbabilities(picks) {
  const p = picks.reduce((acc, x) => acc * (x.chance ?? 0), 1), byGame = {};
  for (const x of picks) byGame[x.gameId] = (byGame[x.gameId] || 0) + 1;
  const correlatedGames = Object.keys(byGame).filter(g => byGame[g] > 1);
  return { combined: +p.toFixed(4), combinedPct: +(p * 100).toFixed(1), independenceAssumed: true, correlatedGames, warning: correlatedGames.length ? `Picks in ${correlatedGames.length} shared game(s) are correlated.` : null };
}
module.exports = { buildMatchup, buildAllProps, combineProbabilities };
