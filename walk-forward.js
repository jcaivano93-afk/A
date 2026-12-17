'use strict';

const { wilsonLowerBound } = require('./candidate-ranking');

const METHODS = ['model_recommended', 'always_over', 'last5_majority', 'season_majority'];

function knownNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

function gradeSide(actual, threshold, side) {
  if (!knownNumber(actual)) return { status: 'missing_actual', hit: null };
  // Anytime-TD scorer markets are yes/no; "yes" grades as the positive event.
  const normalizedSide = side === 'yes' ? 'over' : side;
  if (!knownNumber(threshold) || !['over', 'under'].includes(normalizedSide)) return { status: 'no_valid_side_or_threshold', hit: null };
  const a = Number(actual), line = Number(threshold);
  if (a === line) return { status: 'push', hit: null };
  const hit = normalizedSide === 'over' ? a > line : a < line;
  return { status: hit ? 'hit' : 'miss', hit };
}

function majoritySide(values, threshold) {
  if (!knownNumber(threshold)) return null;
  const known = (values || []).filter(knownNumber).map(Number);
  const over = known.filter(value => value > Number(threshold)).length;
  const under = known.filter(value => value < Number(threshold)).length;
  return over === under ? null : over > under ? 'over' : 'under';
}

function seasonMajoritySide(candidate) {
  const over = candidate.evidence?.over?.season?.rate;
  const under = candidate.evidence?.under?.season?.rate;
  if (!knownNumber(over) || !knownNumber(under) || Number(over) === Number(under)) return null;
  return Number(over) > Number(under) ? 'over' : 'under';
}

function validPregameSnapshot(gameId, game, pick, frozenAt, scheduleByGame) {
  const cutoff = pick?.pregameCutoff;
  const targetKickoff = Date.parse(game?.kickoff_iso || '');
  const frozenTime = Date.parse(frozenAt || '');
  const builtTime = Date.parse(cutoff?.builtAt || '');
  if (!Number.isFinite(frozenTime) || frozenTime >= targetKickoff ||
      !Number.isFinite(builtTime) || builtTime >= targetKickoff) {
    return { ok: false, reason: 'frozen_prediction_not_created_before_kickoff' };
  }
  if (!cutoff || cutoff.sourceAsOfKickoff !== true ||
      String(cutoff.targetGameId) !== String(gameId) ||
      !Number.isFinite(targetKickoff) ||
      Date.parse(cutoff.targetKickoffIso || '') !== targetKickoff ||
      !Array.isArray(cutoff.eligibleGameIds)) {
    return { ok: false, reason: 'missing_or_unverified_target_specific_pregame_snapshot' };
  }
  for (const historicalId of cutoff.eligibleGameIds) {
    const historical = scheduleByGame[historicalId];
    const historicalKickoff = Date.parse(historical?.kickoff_iso || '');
    const complete = historical?.home_score !== null && historical?.home_score !== undefined &&
      historical?.away_score !== null && historical?.away_score !== undefined;
    const regularSeason = String(historical?.season_type || historical?.game_type || 'REG').toUpperCase() === 'REG';
    if (String(historicalId) === String(gameId) || !historical || !Number.isFinite(historicalKickoff) ||
        historicalKickoff >= targetKickoff || !complete || !regularSeason) {
      return { ok: false, reason: 'historical_cutoff_contains_future_incomplete_or_non_regular_game' };
    }
  }
  return { ok: true };
}

function summarize(records, method, scope = 'all_candidates') {
  const selected = scope === 'top_ranked' ? records.filter(row => row.candidateRank === 1) : records;
  const outcomes = selected.map(row => row.outcomes[method]);
  const hits = outcomes.filter(outcome => outcome.status === 'hit').length;
  const misses = outcomes.filter(outcome => outcome.status === 'miss').length;
  const pushes = outcomes.filter(outcome => outcome.status === 'push').length;
  const missingActual = outcomes.filter(outcome => outcome.status === 'missing_actual').length;
  const invalid = outcomes.filter(outcome => outcome.status === 'no_valid_side_or_threshold').length;
  const graded = hits + misses;
  return {
    method, scope, candidates: selected.length, graded, hits, misses, pushes,
    missingActual, invalid, hitRate: graded ? hits / graded : null,
    wilsonLower95: wilsonLowerBound(hits, graded),
  };
}

function groupSummaries(records, keyFn, method) {
  const groups = new Map();
  for (const record of records) {
    const key = keyFn(record);
    if (key == null || key === '') continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  return Object.fromEntries([...groups.entries()].sort(([a], [b]) => String(a).localeCompare(String(b)))
    .map(([key, rows]) => [key, summarize(rows, method)]));
}

function evaluateFrozenPredictions({ scheduleByGame = {}, frozenEntriesByGame = {}, statsByGame = {} } = {}) {
  const games = Object.values(scheduleByGame).slice().sort((a, b) =>
    Date.parse(a.kickoff_iso || '') - Date.parse(b.kickoff_iso || '') ||
    String(a.game_id).localeCompare(String(b.game_id)));
  const coverage = {
    scheduledGames: games.length, completedGames: 0, frozenPredictionGames: 0,
    verifiedPregameGames: 0, unverifiedPregameGames: 0, completedGamesWithoutFrozenPrediction: 0,
    frozenGamesWithoutPick: 0, pendingGames: 0, topPickOnlyGames: 0,
    gamesWithCandidates: 0, candidateRecords: 0, invalidCandidateRecords: 0,
    cutoffLeakageViolations: 0, postKickoffPredictionViolations: 0,
  };
  const records = [];

  for (const game of games) {
    const gameId = String(game.game_id || '');
    const isFinal = game.home_score !== null && game.home_score !== undefined &&
      game.away_score !== null && game.away_score !== undefined;
    if (isFinal) coverage.completedGames++;

    if (!Object.prototype.hasOwnProperty.call(frozenEntriesByGame, gameId)) {
      if (isFinal) coverage.completedGamesWithoutFrozenPrediction++;
      continue;
    }
    coverage.frozenPredictionGames++;
    const frozenEntry = frozenEntriesByGame[gameId];
    const pick = frozenEntry?.pick || null;
    const frozenAt = frozenEntry?.frozenAt || null;
    if (!pick) {
      coverage.frozenGamesWithoutPick++;
      continue;
    }

    const validation = validPregameSnapshot(gameId, game, pick, frozenAt, scheduleByGame);
    if (!validation.ok) {
      coverage.unverifiedPregameGames++;
      if (validation.reason === 'historical_cutoff_contains_future_incomplete_or_non_regular_game') coverage.cutoffLeakageViolations++;
      if (validation.reason === 'frozen_prediction_not_created_before_kickoff') coverage.postKickoffPredictionViolations++;
      continue;
    }
    coverage.verifiedPregameGames++;
    if (!isFinal) {
      coverage.pendingGames++;
      continue;
    }

    const candidateList = Array.isArray(pick.candidateProps) && pick.candidateProps.length
      ? pick.candidateProps : [pick];
    if (candidateList.length === 1 && candidateList[0] === pick) coverage.topPickOnlyGames++;
    coverage.gamesWithCandidates++;
    const statsRows = statsByGame[gameId] || [];
    const statsByPlayer = new Map(statsRows.map(row => [String(row.gsis_id || ''), row]));

    candidateList.forEach((candidate, index) => {
      const player = candidate.player || pick.player || {};
      const playerId = String(player.gsis_id || '');
      const prop = String(candidate.prop || '');
      const threshold = candidate.usualNumber;
      const actualRow = playerId ? statsByPlayer.get(playerId) : null;
      const actualRaw = actualRow?.stats?.[prop];
      const actual = knownNumber(actualRaw) ? Number(actualRaw) : null;
      const candidateRank = Number(candidate.historicalEvidenceRank || index + 1);
      const seasonSide = seasonMajoritySide(candidate);
      const last5Side = majoritySide(candidate.last5, threshold);
      const outcomes = {
        model_recommended: gradeSide(actual, threshold, candidate.recommendedSide),
        always_over: gradeSide(actual, threshold, 'over'),
        last5_majority: gradeSide(actual, threshold, last5Side),
        season_majority: gradeSide(actual, threshold, seasonSide),
      };
      const invalid = !playerId || !prop || !knownNumber(threshold) ||
        !['over', 'under'].includes(candidate.recommendedSide);
      if (invalid) coverage.invalidCandidateRecords++;
      coverage.candidateRecords++;
      records.push({
        gameId, week: Number(game.week), matchup: `${game.away_team} @ ${game.home_team}`,
        kickoff: game.kickoff_iso, frozenAt, modelVersion: pick.pregameCutoff?.modelVersion || 'unknown',
        pregameBuiltAt: pick.pregameCutoff?.builtAt || null,
        candidateRank, isTopRanked: candidateRank === 1,
        playerId: playerId || null, player: player.full_name || player.name || player.display_name || playerId || null,
        team: player.team || null, position: player.position || null, prop: prop || null,
        referenceThreshold: knownNumber(threshold) ? Number(threshold) : null,
        recommendedSide: candidate.recommendedSide || null,
        last5: candidate.last5 || null, n: candidate.n ?? null,
        rankingPolicy: candidate.evidence?.rankingPolicy || null,
        evidence: candidate.evidence || null,
        actual, actualStatus: actual === null ? 'missing_actual' : 'available',
        outcomes,
        invalidPrediction: invalid,
      });
    });
  }

  const byMethod = {};
  for (const method of METHODS) {
    byMethod[method] = {
      allCandidates: summarize(records, method, 'all_candidates'),
      topRanked: summarize(records, method, 'top_ranked'),
    };
  }
  const byWeek = {};
  for (const week of [...new Set(records.map(row => row.week))].sort((a, b) => a - b)) {
    const weekRows = records.filter(row => row.week === week);
    byWeek[week] = Object.fromEntries(METHODS.map(method => [method, {
      allCandidates: summarize(weekRows, method, 'all_candidates'),
      topRanked: summarize(weekRows, method, 'top_ranked'),
    }]));
  }
  const byProp = groupSummaries(records, row => row.prop, 'model_recommended');
  const byPropSide = groupSummaries(records, row => row.prop && row.recommendedSide ? `${row.prop}|${row.recommendedSide}` : null, 'model_recommended');
  const byPositionProp = groupSummaries(records, row => row.position && row.prop ? `${row.position}|${row.prop}` : null, 'model_recommended');
  const byPositionPropSide = groupSummaries(records, row => row.position && row.prop && row.recommendedSide ? `${row.position}|${row.prop}|${row.recommendedSide}` : null, 'model_recommended');
  const byModelVersion = groupSummaries(records, row => row.modelVersion, 'model_recommended');

  return {
    schemaVersion: 1, method: 'frozen_pregame_historical_only_walk_forward_v1',
    generatedAt: new Date().toISOString(),
    probabilityStatus: 'not_calibrated',
    thresholdStatus: 'model_reference_threshold_not_sportsbook_line',
    coverage, byMethod, byWeek, byProp, byPropSide, byPositionProp, byPositionPropSide, byModelVersion,
    candidates: records,
    notes: [
      'Only immutable frozen predictions with verified target-specific pregame cutoffs are evaluated.',
      'Historical outcomes are used only for grading; they are not used to rebuild or alter the frozen prediction.',
      'Reference thresholds are model-generated historical thresholds, not sportsbook lines or betting prices.',
      'Hit rates and Wilson bounds summarize historical outcomes; they are not calibrated forward probabilities.',
      'Candidate-level observations within a game are correlated and must not be treated as independent bets.',
      'Pushes, missing actual statistics, and invalid predictions are reported separately and excluded from the decisive hit-rate denominator.',
      'The always-over, last-five-majority, and season-majority rows are simple historical comparators, not tuned models.',
    ],
  };
}

module.exports = { METHODS, gradeSide, majoritySide, validPregameSnapshot, summarize, evaluateFrozenPredictions };
