'use strict';

const { PROPS_BY_POS, COUNT_PROPS, isAllowedPropForPosition, isExcludedPlayer } = require('./prop-catalog');
const { sideEvidence, rankCandidates } = require('./candidate-ranking');
const NO_GOODUPTO = new Set(['anytime_td']);
const LABELS = { strong: 'High historical rate', lean: 'Moderate historical rate', weak: 'Low historical rate' };

function isKnownNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}
function median(a) { const values = (a || []).filter(isKnownNumber).map(Number); if (!values.length) return null; const s = values.sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function mean(a) { const values = (a || []).filter(isKnownNumber).map(Number); return values.length ? values.reduce((x, y) => x + y, 0) / values.length : null; }

function usualNumber(last5, prop) {
  if (!last5 || !last5.length) return null;
  const med = median(last5);
  if (med == null) return null;
  const threshold = Math.ceil(med * 2) / 2;
  return threshold === 0 && COUNT_PROPS.has(prop) ? 0.5 : threshold;
}

function normCdf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return 0.5 * (1 + sign * y);
}

function poisson(k, lambda) {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let fact = 1; for (let i = 2; i <= k; i++) fact *= i;
  return Math.exp(-lambda) * Math.pow(lambda, k) / fact;
}

function computeSd(last5, meanVal, prop) {
  last5 = (last5 || []).filter(isKnownNumber).map(Number);
  if (last5.length < 2) { const floor = COUNT_PROPS.has(prop) ? 0.6 : Math.max(8, 0.20 * (meanVal || 0)); return floor; }
  const m = mean(last5);
  const v = last5.reduce((a, x) => a + (x - m) ** 2, 0) / (last5.length - 1);
  const sd = Math.sqrt(v);
  const floor = COUNT_PROPS.has(prop) ? 0.5 : 0.18 * (meanVal || m);
  return Math.max(sd, floor);
}

function empiricalSideRate(tendency, threshold, side) {
  const values = (tendency.last5 || []).filter(isKnownNumber).map(Number);
  if (!values.length || !isKnownNumber(threshold)) return null;
  // Pushes are excluded from both sides, matching the grading rules.
  const decisive = values.filter(v => v !== Number(threshold));
  if (!decisive.length) return 0.5;
  const hits = decisive.filter(v => side === 'over' ? v > Number(threshold) : v < Number(threshold)).length;
  return (hits + 2) / (decisive.length + 4);
}
function rawChanceOver(prop, threshold, tendency) {
  // Historical reference threshold only; this is not a sportsbook-line probability.
  return empiricalSideRate(tendency, threshold, 'over');
}
function rawChanceUnder(prop, threshold, tendency) {
  return empiricalSideRate(tendency, threshold, 'under');
}

function blendWithTrust(raw) {
  // Legacy function name retained for compatibility. A smoothed historical
  // hit rate is not calibrated by a prop-level hit-rate multiplier.
  return raw == null || !Number.isFinite(Number(raw)) ? null : Number(raw);
}

function anytimeTdChance(tendency) {
  const values = (tendency.last5 || []).filter(isKnownNumber).map(Number);
  if (!values.length) return null;
  const hits = values.filter(v => v > 0).length;
  return (hits + 2) / (values.length + 4);
}

function findGoodUpto(prop, tendency, propTrust) {
  if (NO_GOODUPTO.has(prop)) return null;
  const sd = computeSd(tendency.last5, tendency.mean, prop);
  const meanVal = tendency.weightedMean;
  let start = Math.floor((meanVal + 0.5 * sd) * 2) / 2;
  let best = null;
  for (let x = start; x >= start - 3 * sd; x -= 0.5) {
    const raw = rawChanceOver(prop, x, tendency);
    const blended = raw;
    if (blended >= 0.60) { best = x; break; }
    if (x < 0) break;
  }
  return best;
}

function labelFor(chance) {
  if (chance == null) return LABELS.weak;
  if (chance >= 0.65) return LABELS.strong;
  if (chance >= 0.60) return LABELS.lean;
  return LABELS.weak;
}

function helpsAndHurts({ player, tendency, prop, defenseRank, injury, gameCtx, tdBreakdown }) {
  const helps = [], hurts = [];
  if (tendency.trend === 'up') helps.push(`Trending up: last 5 avg ${tendency.last5Mean} vs season ${tendency.mean}`);
  if (tendency.trend === 'down') hurts.push(`Trending down: last 5 avg ${tendency.last5Mean} vs season ${tendency.mean}`);
  if (tendency.roleChange && tendency.recentSnapShare > tendency.earlierSnapShare) helps.push(`Role up: snap ${Math.round(tendency.earlierSnapShare * 100)}% -> ${Math.round(tendency.recentSnapShare * 100)}%`);
  if (tendency.roleChange && tendency.recentSnapShare < tendency.earlierSnapShare) hurts.push(`Role down: snap ${Math.round(tendency.earlierSnapShare * 100)}% -> ${Math.round(tendency.recentSnapShare * 100)}%`);
  if (defenseRank) {
    if (defenseRank.rank >= 24) helps.push(`Weak defense: rank ${defenseRank.rank}`);
    if (defenseRank.rank <= 8) hurts.push(`Tough defense: rank ${defenseRank.rank}`);
  }
  if (injury.report === 'Questionable') hurts.push('Questionable on injury report');
  if (tendency.n < 5) hurts.push(`Small sample: only ${tendency.n} games`);
  if (prop === 'anytime_td' && tdBreakdown) {
    const pos = player.position;
    if (tdBreakdown.rushFactor >= 1.3) helps.push(`Weak vs ${pos} rush TDs (${tdBreakdown.rushFactor}x)`);
    if (tdBreakdown.rushFactor <= 0.75) hurts.push(`Tough vs ${pos} rush TDs (${tdBreakdown.rushFactor}x)`);
    if (tdBreakdown.passFactor >= 1.3) helps.push(`Weak vs ${pos} pass TDs (${tdBreakdown.passFactor}x)`);
    if (tdBreakdown.passFactor <= 0.75) hurts.push(`Tough vs ${pos} pass TDs (${tdBreakdown.passFactor}x)`);
  }
  return { helps: helps.slice(0, 3), hurts: hurts.slice(0, 3) };
}

const MIN_RECENT_MEAN = {
  passing_yards: 100, rushing_yards: 20, receiving_yards: 15, rush_rec_yards: 30,
  rush_attempts: 5, completions: 10, attempts: 15, receptions: 1,
  longest_reception: 10, longest_rush: 5, fg_attempts: 1,
};

function candidateEvidence({ tendency, studyPlayer, prop, threshold }) {
  const recentValues = tendency.last5 || [];
  const seasonValues = (studyPlayer.fullGames || []).map(game => game.stats?.[prop] ?? null);
  return {
    over: { recent: sideEvidence(recentValues, threshold, 'over'), season: sideEvidence(seasonValues, threshold, 'over') },
    under: { recent: sideEvidence(recentValues, threshold, 'under'), season: sideEvidence(seasonValues, threshold, 'under') },
    rankingPolicy: 'historical_consistency_wilson_lower_bound_v1',
  };
}

function buildCandidate({ player, prop, studyPlayer, propTrust, injury, defenseRankByProp, gameCtx, tdContext, opponentTeam, weights }) {
  const tendency = studyPlayer.tendencies[prop];
  if (!tendency || tendency.n < 4) return null;
  const recent = (tendency.last5 || []).filter(isKnownNumber).map(Number);
  // A sack under at 0.5 is not a useful candidate when the defender has no
  // sacks in any of his last five appearances: this otherwise dominates the
  // slate as a trivial 5/5 under despite negligible pass-rush production.
  if (prop === 'sacks' && recent.filter(v => v > 0).length === 0) return null;
  // Reject thin appearance logs, zero/negative reference lines, and players
  // without repeatable recent involvement. Do not turn a zero median into a pick.
  if (recent.length < 4) return null;
  const usual = prop === 'anytime_td' ? 0.5 : usualNumber(recent, prop);
  if (usual == null || usual <= 0) return null;
  const usage = studyPlayer.tendencies || {};
  const avg = key => mean((usage[key]?.last5 || []).filter(isKnownNumber).map(Number)) || 0;
  if (['passing_yards','passing_tds','interceptions','completions','attempts','longest_pass'].includes(prop) && avg('attempts') < 15) return null;
  if (['receiving_yards','receptions','targets','longest_reception','receiving_tds'].includes(prop) && avg('targets') < 2) return null;
  if (['rushing_yards','rush_attempts','longest_rush','rushing_tds'].includes(prop) && avg('rush_attempts') < 4) return null;
  if (['rush_rec_yards','anytime_td'].includes(prop) && avg('rush_attempts') < 4 && avg('targets') < 2) return null;
  const minMean = MIN_RECENT_MEAN[prop];
  if (minMean != null && mean(recent) < minMean) return null;
  if (minMean != null && recent.filter(v => v > 0).length < 3) return null;
  const evidence = candidateEvidence({ tendency, studyPlayer, prop, threshold: usual });
  const defenseRank = defenseRankByProp || studyPlayer._study?.defenseRanks?.[player.position]?.[prop]?.[opponentTeam] || null;

  const T = require('./tuning');
  const oppF = T.opponentFactor({ study: studyPlayer._study, player, prop, opponentTeam });
  const acrF = T.acrossFactor({ study: studyPlayer._study, player, prop, matchup: studyPlayer._matchup });
  const setF = T.setupFactor({ prop, gameCtx });
  const projection = T.adjustedProjection({ base: tendency.weightedMean, weights, oppF, acrF, setF });

  if (prop === 'anytime_td') {
    const TdCtx = require('./td-context');
    const canV2 = tdContext && tdContext.tdDefense && tendency.byType && tendency.byType.rush && tendency.byType.pass;
    if (!canV2) {
      const raw = anytimeTdChance(tendency);
      const chance = raw;
      return { player, prop, usualNumber: 0.5, chance: +chance.toFixed(3), chanceOver: +chance.toFixed(3), chanceUnder: +(1 - chance).toFixed(3), recommendedSide: chance >= 0.5 ? 'over' : 'under', bestSideChance: +Math.max(chance, 1 - chance).toFixed(3), projection: +projection.toFixed(2), goodUpto: null, label: labelFor(Math.max(chance, 1 - chance)), last5: tendency.last5, seasonMean: tendency.mean, last5Mean: tendency.last5Mean, n: tendency.n, trend: tendency.trend, roleChange: tendency.roleChange, defenseRank: defenseRankByProp, tdModel: 'historical-frequency-only', evidence, ...helpsAndHurts({ player, tendency, prop, defenseRank: defenseRankByProp, injury, gameCtx }) };
    }
    const v2 = TdCtx.anytimeTdChanceV2({ player, tendency, tdDefense: tdContext.tdDefense, teamTendency: tdContext.teamTendency, redZone: tdContext.redZone, opponentTeam, playerTeam: player.team, leagueAvg: tdContext.leagueAvg });
    const empiricalTdRate = anytimeTdChance(tendency);
    const chance = empiricalTdRate; // V2 matchup factors are not validated or calibrated; do not let them alter the displayed rate.
    return { player, prop, usualNumber: 0.5, chance: +chance.toFixed(3), chanceUnder: +(1 - chance).toFixed(3), recommendedSide: chance >= 0.5 ? 'over' : 'under', bestSideChance: +Math.max(chance, 1 - chance).toFixed(3), projection: +tendency.weightedMean.toFixed(2), goodUpto: null, evidence, label: labelFor(Math.max(chance, 1 - chance)), last5: tendency.last5, seasonMean: tendency.mean, last5Mean: tendency.last5Mean, n: tendency.n, trend: tendency.trend, roleChange: tendency.roleChange, defenseRank, tdModel: 'historical-frequency-only', tdBreakdown: v2.breakdown, ...helpsAndHurts({ player, tendency, prop, defenseRank: null, injury, gameCtx, tdBreakdown: v2.breakdown }) };
  }

  if (usual == null || usual <= 0) return null;
  const tAdj = { ...tendency, weightedMean: projection };
  const raw = rawChanceOver(prop, usual, tAdj);
  const rawUnder = rawChanceUnder(prop, usual, tAdj);
  const chance = raw;
  const chanceUnder = rawUnder;
  const recommendedSide = chance >= chanceUnder ? 'over' : 'under';
  const bestSideChance = Math.max(chance, chanceUnder);
  const goodUpto = findGoodUpto(prop, tAdj, propTrust);
  return { player, prop, usualNumber: usual, chance: +chance.toFixed(3), chanceUnder: +chanceUnder.toFixed(3), recommendedSide, bestSideChance: +bestSideChance.toFixed(3), projection: +projection.toFixed(2), goodUpto, evidence, label: labelFor(bestSideChance), last5: tendency.last5, seasonMean: tendency.mean, last5Mean: tendency.last5Mean, n: tendency.n, trend: tendency.trend, roleChange: tendency.roleChange, defenseRank, ...helpsAndHurts({ player, tendency, prop, defenseRank, injury, gameCtx }) };
}

function pickGame({ gameId, study, propTrust, eligiblePlayers, gameCtx, tdContext, weights, pbpByGame, ftnByGame, playersByGsis }) {
  const candidates = [];
  for (const e of eligiblePlayers) {
    if (isExcludedPlayer(e)) continue;
    const sp = study.players[e.gsis_id];
    if (!sp) continue;
    sp._study = study;
    const opponentTeam = e.team === gameCtx.homeTeam ? gameCtx.awayTeam : gameCtx.homeTeam;
    const props = PROPS_BY_POS[sp.position] || [];
    for (const prop of props) {
      if (!isAllowedPropForPosition(sp.position, prop)) continue;
      const c = buildCandidate({
        player: { ...e, team: e.team }, prop, studyPlayer: sp, propTrust,
        injury: e.injury,
        defenseRankByProp: study.defenseRanks?.[sp.position]?.[prop]?.[opponentTeam] ?? sp.recentGames[0]?.defenseRanks?.[prop] ?? null,
        gameCtx, tdContext, opponentTeam,
        weights: weights || require('./tuning').DEFAULT_WEIGHTS,
      });
      if (c) candidates.push(c);
    }
  }
  if (!candidates.length) return null;
  const ranked = rankCandidates(candidates);
  const overRanked = rankCandidates(candidates.filter(candidate =>
    candidate.evidence?.over?.recent?.rate != null && candidate.evidence.over.recent.rate > 0.5), 'over');
  const underRanked = rankCandidates(candidates.filter(candidate =>
    candidate.evidence?.under?.recent?.rate != null && candidate.evidence.under.recent.rate > 0.5), 'under');
  const best = ranked[0];
  best.candidateProps = ranked.map((candidate, index) => ({ ...candidate, historicalEvidenceRank: index + 1 }));
  best.topOver = overRanked.length ? { ...overRanked[0] } : null;
  best.topUnder = underRanked.length ? { ...underRanked[0] } : null;
  best.candidateCount = candidates.length;
  return best;
}

function gradePick({ pick, actualStat }) {
  if (actualStat == null) return { hit: null, actual: null, missLabel: 'unclear' };
  const delta = actualStat - pick.usualNumber;
  if (delta === 0) return { hit: null, actual: actualStat, push: true, missLabel: 'push' };
  const hit = pick.recommendedSide === 'under' ? delta < 0 : delta > 0;
  let missLabel = null;
  if (!hit) {
    if (pick.roleChange && pick.trend === 'down') missLabel = 'role change';
    else if (pick.gameCtx && pick.gameCtx.blowout) missLabel = 'game script';
    else if (pick.injuryReport === 'Questionable') missLabel = 'injury';
    else if (pick.defenseRank && pick.defenseRank.rank <= 8) missLabel = 'wrong matchup read';
    else missLabel = 'unclear';
  }
  return { hit, actual: actualStat, missLabel };
}

module.exports = { usualNumber, rawChanceOver, rawChanceUnder, blendWithTrust, anytimeTdChance, findGoodUpto, labelFor, helpsAndHurts, buildCandidate, pickGame, gradePick, PROPS_BY_POS, COUNT_PROPS, NO_GOODUPTO, LABELS };
