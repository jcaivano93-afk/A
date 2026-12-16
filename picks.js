'use strict';

// Market universe is data-driven: only props with an actual player tendency
// (and at least three observed appearances) become candidates.
const PROPS_BY_POS = {
  QB: ['passing_yards','completions','attempts','pass_tds','interceptions','sacks_suffered','pass_rush_yards','rushing_yards','rush_attempts','kick_returns','kick_return_yards','punt_returns','punt_return_yards','kick_return_tds','punt_return_tds','anytime_td'],
  RB: ['rushing_yards','rush_attempts','rushing_tds','receiving_yards','receptions','targets','receiving_tds','rush_rec_yards','longest_reception','anytime_td'],
  WR: ['receiving_yards','receptions','targets','receiving_tds','rush_rec_yards','longest_reception','rushing_yards','rush_attempts','kick_returns','kick_return_yards','punt_returns','punt_return_yards','kick_return_tds','punt_return_tds','anytime_td'],
  TE: ['receiving_yards','receptions','targets','receiving_tds','rush_rec_yards','longest_reception','rushing_yards','rush_attempts','anytime_td'],
  FB: ['rushing_yards','rush_attempts','rushing_tds','receiving_yards','receptions','targets','anytime_td'],
  EDGE: ['sacks','qb_hits','tackles_for_loss','tackles_solo','tackles_assisted','tackles_combined','forced_fumbles','fumble_recoveries','def_interceptions','passes_defended','def_tds'],
  NT: ['sacks','qb_hits','tackles_for_loss','tackles_solo','tackles_assisted','tackles_combined','forced_fumbles','fumble_recoveries','def_interceptions','passes_defended','def_tds'],
  ILB: ['tackles_solo','tackles_assisted','tackles_combined','sacks','qb_hits','tackles_for_loss','forced_fumbles','fumble_recoveries','def_interceptions','passes_defended','def_tds'],
  OLB: ['tackles_solo','tackles_assisted','tackles_combined','sacks','qb_hits','tackles_for_loss','forced_fumbles','fumble_recoveries','def_interceptions','passes_defended','def_tds'],
  DL: ['sacks','qb_hits','tackles_for_loss','tackles_solo','tackles_assisted','tackles_combined','forced_fumbles','fumble_recoveries','def_interceptions','passes_defended','def_tds'],
  DE: ['sacks','qb_hits','tackles_for_loss','tackles_solo','tackles_assisted','tackles_combined','forced_fumbles','fumble_recoveries','def_interceptions','passes_defended','def_tds'],
  DT: ['sacks','qb_hits','tackles_for_loss','tackles_solo','tackles_assisted','tackles_combined','forced_fumbles','fumble_recoveries','def_interceptions','passes_defended','def_tds'],
  LB: ['tackles_solo','tackles_assisted','tackles_combined','sacks','qb_hits','tackles_for_loss','forced_fumbles','fumble_recoveries','def_interceptions','passes_defended','def_tds'],
  DB: ['tackles_solo','tackles_assisted','tackles_combined','def_interceptions','passes_defended','forced_fumbles','fumble_recoveries','kick_returns','kick_return_yards','punt_returns','punt_return_yards','def_tds'],
  CB: ['tackles_solo','tackles_assisted','tackles_combined','def_interceptions','passes_defended','forced_fumbles','fumble_recoveries','def_tds'],
  S: ['tackles_solo','tackles_assisted','tackles_combined','def_interceptions','passes_defended','forced_fumbles','fumble_recoveries','def_tds'],
  FS: ['tackles_solo','tackles_assisted','tackles_combined','def_interceptions','passes_defended','forced_fumbles','fumble_recoveries','def_tds'],
  SS: ['tackles_solo','tackles_assisted','tackles_combined','def_interceptions','passes_defended','forced_fumbles','fumble_recoveries','def_tds'],
  K: ['fg_made','fg_att','fg_long','kicking_points','xp_made','xp_att'],
  P: ['punt_attempts','punt_yards','punt_avg','punt_long'],
  KR: ['kick_returns','kick_return_yards','kick_return_tds','anytime_td'],
  PR: ['punt_returns','punt_return_yards','punt_return_tds','anytime_td'],
};

const COUNT_PROPS = new Set(['interceptions','completions','attempts','rush_attempts','receptions','pass_tds','rushing_tds','receiving_tds','sacks_suffered','anytime_td','sacks','qb_hits','tackles_for_loss','tackles_solo','tackles_assisted','tackles_combined','forced_fumbles','fumble_recoveries','def_interceptions','passes_defended','def_tds','fg_made','fg_att','xp_made','xp_att','punt_attempts','targets','kick_returns','kick_return_yards','kick_return_tds','punt_returns','punt_return_yards','punt_return_tds','special_teams_tds','def_safeties','fg_made','kicking_points','xp_made','punt_yards']);
const NO_GOODUPTO = new Set(['anytime_td']);
const LABELS = { strong: 'Strong', lean: 'Lean', weak: 'Weak' };

function median(a) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function mean(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }

function usualNumber(last5) {
  if (!last5 || !last5.length) return null;
  return Math.ceil(median(last5) * 2) / 2;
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
  if (!last5 || last5.length < 2) { const floor = COUNT_PROPS.has(prop) ? 0.6 : Math.max(8, 0.20 * (meanVal || 0)); return floor; }
  const m = mean(last5);
  const v = last5.reduce((a, x) => a + (x - m) ** 2, 0) / (last5.length - 1);
  const sd = Math.sqrt(v);
  const floor = COUNT_PROPS.has(prop) ? 0.5 : 0.18 * (meanVal || m);
  return Math.max(sd, floor);
}

function rawChanceOver(prop, threshold, tendency) {
  const meanVal = tendency.weightedMean;
  if (COUNT_PROPS.has(prop)) {
    const k = Math.floor(threshold);
    let cdf = 0;
    for (let i = 0; i <= k; i++) cdf += poisson(i, meanVal);
    return Math.max(0, Math.min(1, 1 - cdf));
  }
  const sd = computeSd(tendency.last5, tendency.mean, prop);
  return Math.max(0, Math.min(1, 1 - normCdf((threshold - meanVal) / sd)));
}

function blendWithTrust(raw, propTrust, prop) {
  const t = (propTrust && propTrust[prop] && propTrust[prop].trust) ?? 0.5;
  const scaled = 0.5 + (raw - 0.5) * (t / 0.5);
  return Math.max(0.02, Math.min(0.98, scaled));
}

function anytimeTdChance(tendency) {
  const lambda = Math.max(0.01, tendency.weightedMean);
  return Math.max(0, Math.min(1, 1 - Math.exp(-lambda)));
}

function findGoodUpto(prop, tendency, propTrust) {
  if (NO_GOODUPTO.has(prop)) return null;
  const sd = computeSd(tendency.last5, tendency.mean, prop);
  const meanVal = tendency.weightedMean;
  let start = Math.floor((meanVal + 0.5 * sd) * 2) / 2;
  let best = null;
  for (let x = start; x >= start - 3 * sd; x -= 0.5) {
    const raw = rawChanceOver(prop, x, tendency);
    const blended = blendWithTrust(raw, propTrust, prop);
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

function buildCandidate({ player, prop, studyPlayer, propTrust, injury, defenseRankByProp, gameCtx, tdContext, opponentTeam, weights }) {
  const tendency = studyPlayer.tendencies[prop];
  if (!tendency || tendency.n < 3) return null;

  const T = require('./tuning');
  const oppF = T.opponentFactor({ study: studyPlayer._study, player, prop, opponentTeam });
  const acrF = T.acrossFactor({ study: studyPlayer._study, player, prop, matchup: studyPlayer._matchup });
  const setF = T.setupFactor({ prop, gameCtx });
  const projection = T.adjustedProjection({ base: tendency.weightedMean, weights, oppF, acrF, setF });

  if (prop === 'anytime_td') {
    const TdCtx = require('./td-context');
    const canV2 = tdContext && tdContext.tdDefense && tendency.byType && (tendency.byType.rush || tendency.byType.pass);
    if (!canV2) {
      const raw = anytimeTdChance(tendency);
      const modelChance = blendWithTrust(raw, propTrust, prop);
      const tdHits = tendency.last5.filter(v => v > 0).length;
      const empirical = tendency.last5.length ? (tdHits + 2) / (tendency.last5.length + 4) : 0.5;
      const chance = 0.5 * modelChance + 0.5 * empirical;
      return { player, prop, usualNumber: 0.5, chance: +chance.toFixed(3), modelChance: +modelChance.toFixed(3), last5HitRate: tendency.last5.length ? +(tdHits / tendency.last5.length).toFixed(3) : null, projection: +projection.toFixed(2), goodUpto: null, label: labelFor(chance), last5: tendency.last5, seasonMean: tendency.mean, last5Mean: tendency.last5Mean, n: tendency.n, trend: tendency.trend, roleChange: tendency.roleChange, defenseRank: defenseRankByProp, tdModel: 'v1-fallback', ...helpsAndHurts({ player, tendency, prop, defenseRank: defenseRankByProp, injury, gameCtx }) };
    }
    const v2 = TdCtx.anytimeTdChanceV2({ player, tendency, tdDefense: tdContext.tdDefense, teamTendency: tdContext.teamTendency, redZone: tdContext.redZone, opponentTeam, playerTeam: player.team, leagueAvg: tdContext.leagueAvg });
    const modelChance = blendWithTrust(v2.chance, propTrust, prop);
    const tdHits = tendency.last5.filter(v => v > 0).length;
    const empirical = tendency.last5.length ? (tdHits + 2) / (tendency.last5.length + 4) : 0.5;
    const chance = 0.5 * modelChance + 0.5 * empirical;
    return { player, prop, usualNumber: 0.5, chance: +chance.toFixed(3), modelChance: +modelChance.toFixed(3), last5HitRate: tendency.last5.length ? +(tdHits / tendency.last5.length).toFixed(3) : null, projection: +v2.lambda.toFixed(2), goodUpto: null, label: labelFor(chance), last5: tendency.last5, seasonMean: tendency.mean, last5Mean: tendency.last5Mean, n: tendency.n, trend: tendency.trend, roleChange: tendency.roleChange, defenseRank: null, tdModel: 'v2', tdBreakdown: v2.breakdown, ...helpsAndHurts({ player, tendency, prop, defenseRank: null, injury, gameCtx, tdBreakdown: v2.breakdown }) };
  }

  const usual = prop === 'anytime_td' ? 0.5 : usualNumber(tendency.last5);
  if (usual == null) return null;
  const tAdj = { ...tendency, weightedMean: projection };
  const raw = prop === 'anytime_td' ? anytimeTdChance(tAdj) : rawChanceOver(prop, usual, tAdj);
  const modelChance = blendWithTrust(raw, propTrust, prop);
  const hitCount = tendency.last5.filter(v => v > usual).length;
  const empirical = tendency.last5.length ? (hitCount + 2) / (tendency.last5.length + 4) : 0.5;
  // Shrink model confidence toward observed player-level hit frequency.
  // This prevents a season-weighted mean from turning five recent zeroes into
  // a near-certain over at a zero/near-zero line.
  const chance = 0.5 * modelChance + 0.5 * empirical;
  const goodUpto = findGoodUpto(prop, tAdj, propTrust);
  return { player, prop, usualNumber: usual, chance: +chance.toFixed(3), modelChance: +modelChance.toFixed(3), last5HitRate: tendency.last5.length ? +(hitCount / tendency.last5.length).toFixed(3) : null, projection: +projection.toFixed(2), goodUpto, label: labelFor(chance), last5: tendency.last5, seasonMean: tendency.mean, last5Mean: tendency.last5Mean, n: tendency.n, trend: tendency.trend, roleChange: tendency.roleChange, defenseRank: defenseRankByProp, ...helpsAndHurts({ player, tendency, prop, defenseRank: defenseRankByProp, injury, gameCtx }) };
}

function rankGameProps({ gameId, study, propTrust, eligiblePlayers, gameCtx, tdContext, weights, pbpByGame, ftnByGame, playersByGsis }) {
  const candidates = [];
  for (const e of eligiblePlayers) {
    const sp = study.players[e.gsis_id];
    if (!sp) continue;
    sp._study = study;
    const opponentTeam = e.team === gameCtx.homeTeam ? gameCtx.awayTeam : gameCtx.homeTeam;
    const props = PROPS_BY_POS[sp.position] || [];
    for (const prop of props) {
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
  candidates.sort((a, b) => { if (b.chance !== a.chance) return b.chance - a.chance; return (a.usualNumber ?? 0) - (b.usualNumber ?? 0); });
  return candidates;
}

function pickGame(args) {
  const candidates = rankGameProps(args);
  return candidates[0] || null;
}

function gradePick({ pick, actualStat }) {
  if (actualStat == null) return { hit: null, actual: null, missLabel: 'unclear' };
  const hit = actualStat > pick.usualNumber;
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

module.exports = { usualNumber, rawChanceOver, blendWithTrust, anytimeTdChance, findGoodUpto, labelFor, helpsAndHurts, buildCandidate, rankGameProps, pickGame, gradePick, PROPS_BY_POS, COUNT_PROPS, NO_GOODUPTO, LABELS };
