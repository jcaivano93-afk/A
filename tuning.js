'use strict';

const DEFAULT_WEIGHTS = { opp: 0.25, across: 0.25, setup: 0.25 };

function opponentFactor({ study, player, prop, opponentTeam }) {
  const rank = study.defenseRanks?.[player.position]?.[prop]?.[opponentTeam];
  if (!rank) return 1.0;
  const r = rank.rank;
  if (r <= 8) return 0.6;
  if (r >= 24) return 1.4;
  if (r >= 17) return 1.15;
  return 0.85;
}
function acrossFactor({ study, player, prop, matchup }) {
  if (!matchup || !matchup.across || matchup.across.confidence === 'none') return 1.0;
  const compRate = matchup.across.defenders.reduce((a, d) => a + (d.targets ? d.completions / d.targets : 0), 0) / (matchup.across.defenders.length || 1);
  return Math.max(0.6, Math.min(1.4, 1 + (compRate - 0.6) * 1.5));
}
function setupFactor({ prop, gameCtx }) {
  let f = 1.0;
  if (gameCtx?.roof === 'dome' && (prop === 'passing_yards' || prop === 'receiving_yards')) f *= 1.05;
  if (gameCtx?.spread != null) {
    const s = gameCtx.spread;
    if (s >= 3 && (prop === 'passing_yards' || prop === 'receiving_yards')) f *= 1.08;
    if (s >= 3 && (prop === 'rushing_yards' || prop === 'rush_attempts')) f *= 0.92;
    if (s <= -7 && (prop === 'rushing_yards' || prop === 'rush_attempts')) f *= 1.10;
    if (s <= -7 && (prop === 'passing_yards' || prop === 'receiving_yards')) f *= 0.90;
  }
  return Math.max(0.6, Math.min(1.4, f));
}
function adjustedProjection({ base, weights, oppF, acrF, setF }) {
  let v = base;
  v *= 1 + weights.opp * (oppF - 1);
  v *= 1 + weights.across * (acrF - 1);
  v *= 1 + weights.setup * (setF - 1);
  return v;
}
function logLoss(p, y) {
  const eps = 1e-6;
  const pp = Math.max(eps, Math.min(1 - eps, p));
  return -(y * Math.log(pp) + (1 - y) * Math.log(1 - pp));
}
function chanceUnder({ pick, weights, study }) {
  const P = require('./picks');
  const sp = study.players[pick.player.gsis_id];
  const t = sp?.tendencies?.[pick.prop];
  if (!t) return pick.chance;
  const oppF = opponentFactor({ study, player: pick.player, prop: pick.prop, opponentTeam: pick.opponentTeam });
  const acrF = 1.0;
  const setF = setupFactor({ prop: pick.prop, gameCtx: pick.gameCtx });
  const base = t.weightedMean;
  const adj = adjustedProjection({ base, weights, oppF, acrF, setF });
  const tAdj = { ...t, weightedMean: adj };
  if (pick.prop === 'anytime_td') {
    const raw = P.anytimeTdChance(tAdj);
    return P.blendWithTrust(raw, study.propTrust, pick.prop);
  }
  const raw = P.rawChanceOver(pick.prop, pick.usualNumber, tAdj);
  return P.blendWithTrust(raw, study.propTrust, pick.prop);
}
function sweepWeights({ outcomes, study, current }) {
  const grid = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
  const report = {};
  for (const pillar of ['opp', 'across', 'setup']) {
    let best = null;
    const curve = [];
    for (const v of grid) {
      const w = { ...current, [pillar]: v };
      let total = 0, n = 0;
      for (const o of outcomes) {
        try { const p = chanceUnder({ pick: o.pick, weights: w, study }); total += logLoss(p, o.hit ? 1 : 0); n++; } catch (e) {}
      }
      const mean = n ? total / n : null;
      curve.push({ value: v, meanLogLoss: mean != null ? +mean.toFixed(4) : null });
      if (mean != null && (best == null || mean < best.meanLogLoss)) best = { value: v, meanLogLoss: +mean.toFixed(4) };
    }
    report[pillar] = { best, curve };
  }
  return report;
}
function fitWeights({ outcomes, study, current }) {
  const sweep = sweepWeights({ outcomes, study, current: current || DEFAULT_WEIGHTS });
  return {
    fittedAt: new Date().toISOString(),
    practiceWeeks: '4-10',
    outcomesCount: outcomes.length,
    weights: { ...DEFAULT_WEIGHTS, opp: sweep.opp.best.value, across: sweep.across.best.value, setup: sweep.setup.best.value },
    sweep,
    note: 'Weights frozen at week 10.',
  };
}
module.exports = { DEFAULT_WEIGHTS, opponentFactor, acrossFactor, setupFactor, adjustedProjection, logLoss, chanceUnder, sweepWeights, fitWeights };
