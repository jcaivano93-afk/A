'use strict';

const DEFAULT_WEIGHTS = { opp: 0, across: 0, setup: 0 }; // Disabled until matchup features pass out-of-sample validation.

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
function chanceUnder({ pick }) {
  // Legacy name retained for callers; this is a historical side rate, not a
  // calibrated probability. Always select the rate for the actual recommended side.
  return pick?.recommendedSide === 'under' ? pick.chanceUnder : pick?.chance;
}

function sweepWeights() {
  return { disabled: true, reason: 'Weight tuning is disabled until immutable pregame feature snapshots and chronological out-of-sample validation are implemented.' };
}
function fitWeights() {
  return { disabled: true, reason: 'Weight fitting is disabled; no validated training and holdout procedure is available.' };
}

module.exports = { DEFAULT_WEIGHTS, opponentFactor, acrossFactor, setupFactor, adjustedProjection, logLoss, chanceUnder, sweepWeights, fitWeights };
