'use strict';
const assert = require('node:assert/strict');
const WF = require('./walk-forward');

const targetKickoff = '2026-09-20T17:00:00.000Z';
const priorGame = { game_id: 'prior', kickoff_iso: '2026-09-13T17:00:00.000Z',
  home_team: 'AAA', away_team: 'BBB', home_score: 20, away_score: 17, game_type: 'REG' };
const targetGame = { game_id: 'target', kickoff_iso: targetKickoff,
  home_team: 'AAA', away_team: 'CCC', home_score: 24, away_score: 20, game_type: 'REG' };
const candidate = (id, prop, line, side, rank, last5, seasonOver, seasonUnder) => ({
  player: { gsis_id: id, full_name: id.toUpperCase(), position: 'WR', team: 'AAA' },
  prop, usualNumber: line, recommendedSide: side, historicalEvidenceRank: rank,
  last5, n: last5.length,
  evidence: { rankingPolicy: 'historical_consistency_wilson_lower_bound_v1',
    over: { recent: { rate: 0.6 }, season: { rate: seasonOver } },
    under: { recent: { rate: 0.4 }, season: { rate: seasonUnder } } },
});
const frozen = {
  pregameCutoff: { sourceAsOfKickoff: true, targetGameId: 'target',
    targetKickoffIso: targetKickoff, eligibleGameIds: ['prior'], modelVersion: 'baseline-v1',
    builtAt: '2026-09-20T15:00:00.000Z' },
  candidateProps: [
    candidate('p1', 'receiving_yards', 50.5, 'over', 1, [60,55,20,70,80], 0.6, 0.4),
    candidate('p2', 'rushing_yards', 40.5, 'under', 2, [20,30,35,50,60], 0.3, 0.7),
    candidate('p3', 'receptions', 4.5, 'over', 3, [5,6,2,7,8], 0.6, 0.4),
    candidate('p4', 'receiving_yards', 50, 'over', 4, [50,50,50], 0.5, 0.5),
    candidate('p5', 'rushing_yards', 0.5, 'under', 5, [0,0,1,0,0], 0.2, 0.8),
  ],
};
const report = WF.evaluateFrozenPredictions({
  scheduleByGame: {
    prior: priorGame, target: targetGame,
    noPrediction: { game_id: 'noPrediction', kickoff_iso: '2026-09-21T17:00:00.000Z',
      home_team: 'DDD', away_team: 'EEE', home_score: 10, away_score: 7, game_type: 'REG' },
    pending: { game_id: 'pending', kickoff_iso: '2026-09-22T17:00:00.000Z',
      home_team: 'FFF', away_team: 'GGG', home_score: null, away_score: null, game_type: 'REG' },
    unverified: { game_id: 'unverified', kickoff_iso: '2026-09-23T17:00:00.000Z',
      home_team: 'HHH', away_team: 'III', home_score: 10, away_score: 7, game_type: 'REG' },
    leakage: { game_id: 'leakage', kickoff_iso: '2026-09-24T17:00:00.000Z',
      home_team: 'JJJ', away_team: 'KKK', home_score: 10, away_score: 7, game_type: 'REG' },
    empty: { game_id: 'empty', kickoff_iso: '2026-09-25T17:00:00.000Z',
      home_team: 'LLL', away_team: 'MMM', home_score: 10, away_score: 7, game_type: 'REG' },
    future: { game_id: 'future', kickoff_iso: '2026-09-26T17:00:00.000Z',
      home_team: 'NNN', away_team: 'OOO', home_score: 10, away_score: 7, game_type: 'REG' },
    emptyScore: { game_id: 'emptyScore', kickoff_iso: '2026-09-27T17:00:00.000Z',
      home_team: 'PPP', away_team: 'QQQ', home_score: '', away_score: '', game_type: 'REG' },
    nullScore: { game_id: 'nullScore', kickoff_iso: '2026-09-28T17:00:00.000Z',
      home_team: 'RRR', away_team: 'SSS', home_score: null, away_score: 0, game_type: 'REG' },
    zeroScore: { game_id: 'zeroScore', kickoff_iso: '2026-09-29T17:00:00.000Z',
      home_team: 'TTT', away_team: 'UUU', home_score: 0, away_score: 0, game_type: 'REG' },
  },
  frozenEntriesByGame: {
    target: { frozenAt: '2026-09-20T15:10:00.000Z', pick: frozen },
    pending: { frozenAt: '2026-09-22T15:00:00.000Z', pick: { ...frozen, pregameCutoff: { ...frozen.pregameCutoff, targetGameId: 'pending',
      targetKickoffIso: '2026-09-22T17:00:00.000Z' } } },
    unverified: { frozenAt: '2026-09-23T15:00:00.000Z', pick: { ...frozen, pregameCutoff: { ...frozen.pregameCutoff, sourceAsOfKickoff: false,
      targetGameId: 'unverified', targetKickoffIso: '2026-09-23T17:00:00.000Z' } } },
    leakage: { frozenAt: '2026-09-24T15:00:00.000Z', pick: { ...frozen, pregameCutoff: { ...frozen.pregameCutoff, targetGameId: 'leakage',
      targetKickoffIso: '2026-09-24T17:00:00.000Z', eligibleGameIds: ['future'] } } },
    empty: { frozenAt: '2026-09-25T15:00:00.000Z', pick: null },
  },
  statsByGame: {
    target: [
      { gsis_id: 'p1', stats: { receiving_yards: 65 } },
      { gsis_id: 'p2', stats: { rushing_yards: 45 } },
      { gsis_id: 'p4', stats: { receiving_yards: 50 } },
      { gsis_id: 'p5', stats: { rushing_yards: 0 } },
    ],
  },
});

assert.equal(WF.gradeSide(12, 10, 'over').status, 'hit');
assert.equal(WF.gradeSide(8, 10, 'over').status, 'miss');
assert.equal(WF.gradeSide(10, 10, 'under').status, 'push');
assert.equal(WF.gradeSide(null, 10, 'over').status, 'missing_actual');
assert.equal(WF.hasFinalScore({ home_score: '', away_score: '' }), false,
  'empty score strings are not final scores');
assert.equal(WF.hasFinalScore({ home_score: null, away_score: 0 }), false,
  'one missing score means the game is not final');
assert.equal(WF.hasFinalScore({ home_score: 0, away_score: 0 }), true,
  'a real 0-0 final score is valid');
assert.equal(WF.majoritySide([1, 2, 9, 10], 5), null);
assert.equal(WF.majoritySide([8, 9, 1], 5), 'over');

assert.equal(report.method, 'frozen_pregame_historical_only_walk_forward_v1');
assert.equal(report.probabilityStatus, 'not_calibrated');
assert.equal(report.thresholdStatus, 'model_reference_threshold_not_sportsbook_line');
assert.equal(report.coverage.completedGames, 8,
  'empty and null scores are excluded, while a valid 0-0 final is included');
assert.equal(report.coverage.frozenPredictionGames, 5);
assert.equal(report.coverage.verifiedPregameGames, 2);
assert.equal(report.coverage.unverifiedPregameGames, 2);
assert.equal(report.coverage.cutoffLeakageViolations, 1);
assert.equal(report.coverage.postKickoffPredictionViolations, 0);
assert.equal(report.coverage.completedGamesWithoutFrozenPrediction, 4);
assert.equal(report.coverage.frozenGamesWithoutPick, 1);
assert.equal(report.coverage.pendingGames, 1);
assert.equal(report.coverage.candidateRecords, 5);
assert.equal(report.coverage.topPickOnlyGames, 0);

const model = report.byMethod.model_recommended.allCandidates;
assert.deepEqual({ candidates: model.candidates, graded: model.graded, hits: model.hits,
  misses: model.misses, pushes: model.pushes, missingActual: model.missingActual, hitRate: model.hitRate },
{ candidates: 5, graded: 3, hits: 2, misses: 1, pushes: 1, missingActual: 1, hitRate: 2 / 3 });
assert.equal(report.byMethod.model_recommended.topRanked.hits, 1);
assert.equal(report.byMethod.always_over.allCandidates.hits, 2);
assert.equal(report.byMethod.last5_majority.allCandidates.hits, 2);
assert.equal(report.byMethod.season_majority.allCandidates.hits, 2);
assert.equal(report.candidates.find(row => row.playerId === 'p5').actual, 0,
  'an actual zero is a real outcome, not missing data');
assert.equal(report.byModelVersion['baseline-v1'].candidates, 5);
assert.equal(report.byProp.receiving_yards.candidates, 2);
assert.equal(report.byPropSide['receiving_yards|over'].candidates, 2);
assert.equal(WF.validPregameSnapshot('target', targetGame, frozen, '2026-09-20T18:00:00.000Z', { prior: priorGame }).reason,
  'frozen_prediction_not_created_before_kickoff');
assert.ok(report.notes.some(note => note.includes('not sportsbook lines')));
const blankHistory = { game_id: 'blankHistory', kickoff_iso: '2026-09-19T17:00:00.000Z',
  home_score: '', away_score: '', game_type: 'REG' };
assert.equal(WF.validPregameSnapshot('target', targetGame,
  { ...frozen, pregameCutoff: { ...frozen.pregameCutoff, eligibleGameIds: ['blankHistory'] } },
  '2026-09-20T15:10:00.000Z', { prior: priorGame, blankHistory }).reason,
  'historical_cutoff_contains_future_incomplete_or_non_regular_game',
  'blank-score historical games cannot enter a verified pregame cutoff');
console.log('PASS frozen-pregame walk-forward baseline grading, cutoff integrity, and comparator tests');
