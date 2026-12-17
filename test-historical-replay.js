'use strict';
const assert = require('node:assert/strict');
const H = require('./historical-replay');
const G = require('./gaps');
const PlayerAudit = require('./player-audit');
const Picks = require('./picks');
const { DEFAULT_WEIGHTS } = require('./tuning');

const candidate = (side = 'over') => ({
  usualNumber: 50.5, recommendedSide: side, last5: [55, 60, 40, 70, 30],
  evidence: { over: { season: { rate: 0.6 } }, under: { season: { rate: 0.4 } } },
});
assert.equal(H.gradeCandidate(candidate('over'), 60).model_recommended.status, 'hit');
assert.equal(H.gradeCandidate(candidate('over'), 60).always_under.status, 'miss');
assert.equal(H.gradeCandidate(candidate('over'), 40).always_under.status, 'hit');
assert.equal(H.gradeCandidate(candidate('under'), 60).model_recommended.status, 'miss');
assert.equal(H.gradeCandidate(candidate('over'), 50.5).model_recommended.status, 'push');
assert.equal(H.gradeCandidate(candidate('over'), null).model_recommended.status, 'missing_actual');
assert.equal(H.gradeCandidate(candidate('over'), 60).last5_majority.status, 'hit');

const rows = [
  { candidateRank: 1, outcomes: { model_recommended: { status: 'hit' } } },
  { candidateRank: 2, outcomes: { model_recommended: { status: 'miss' } } },
  { candidateRank: 1, outcomes: { model_recommended: { status: 'push' } } },
  { candidateRank: 3, outcomes: { model_recommended: { status: 'missing_actual' } } },
];
const all = H.summarize(rows, 'model_recommended');
assert.deepEqual({ candidates: all.candidates, graded: all.graded, hits: all.hits,
  misses: all.misses, pushes: all.pushes, missingActual: all.missingActual, hitRate: all.hitRate },
{ candidates: 4, graded: 2, hits: 1, misses: 1, pushes: 1, missingActual: 1, hitRate: 0.5 });
assert.equal(H.summarize(rows, 'model_recommended', 'top_ranked').candidates, 2);
const recActual = H.actualValueForProp({ prop: 'longest_reception', playerId: 'p',
  statRow: { game_id: 'g', stats: { receptions: 2 } },
  pbpRows: [
    { game_id: 'g', complete_pass: 1, receiver_player_id: 'p', receiving_yards: 10 },
    { game_id: 'g', complete_pass: 1, receiver_player_id: 'p', receiving_yards: 30 },
  ] });
assert.equal(recActual, 30);
assert.equal(H.actualValueForProp({ prop: 'longest_reception', playerId: 'p',
  statRow: { game_id: 'g', stats: { receptions: 2 } },
  pbpRows: [{ game_id: 'g', complete_pass: 1, receiver_player_id: 'p', receiving_yards: 10 }] }), null);
assert.equal(H.actualValueForProp({ prop: 'longest_reception', playerId: 'p',
  statRow: { game_id: 'g', stats: { receptions: 0 } }, pbpRows: [] }), 0);
assert.equal(H.actualValueForProp({ prop: 'longest_rush', playerId: 'p',
  statRow: { game_id: 'g', stats: { rush_attempts: 2 } },
  pbpRows: [
    { game_id: 'g', rush_attempt: 1, rusher_player_id: 'p', yards_gained: 3 },
    { game_id: 'g', rush_attempt: 1, rusher_player_id: 'p', yards_gained: 9 },
  ] }), 9);
assert.equal(H.actualValueForProp({ prop: 'longest_pass', playerId: 'p',
  statRow: { game_id: 'g', stats: { completions: 2 } },
  pbpRows: [
    { game_id: 'g', complete_pass: 1, passer_player_id: 'p', yards_gained: 5 },
    { game_id: 'g', complete_pass: 1, passer_player_id: 'p', yards_gained: 25 },
  ] }), 25);

const split = H.groupedSummaries([
  { recommendedSide: 'over', position: 'WR', prop: 'receiving_yards',
    candidateRank: 1, outcomes: { model_recommended: { status: 'hit' } } },
  { recommendedSide: 'under', position: 'RB', prop: 'rushing_yards',
    candidateRank: 1, outcomes: { model_recommended: { status: 'miss' } } },
], row => row.recommendedSide);
assert.equal(split.over.allCandidates.hits, 1);
assert.equal(split.under.allCandidates.misses, 1);

const baselineMap = new Map();
H.updateHistoricalBaseline([
  { position: 'WR', prop: 'receiving_yards', outcomes: {
    always_over: { status: 'hit' }, always_under: { status: 'miss' } } },
  { position: 'WR', prop: 'receiving_yards', outcomes: {
    always_over: { status: 'push' }, always_under: { status: 'push' } } },
  { position: 'RB', prop: 'rushing_yards', outcomes: {
    always_over: { status: 'missing_actual' }, always_under: { status: 'missing_actual' } } },
], baselineMap);
assert.deepEqual(baselineMap.get('WR|receiving_yards|over'), { hits: 1, n: 1 });
assert.deepEqual(baselineMap.get('WR|receiving_yards|under'), { hits: 0, n: 1 });
assert.equal(baselineMap.has('RB|rushing_yards|over'), false,
  'pushes and missing actuals must not contaminate the historical baseline');


const target = { game_id: 'target', week: 4, kickoff_iso: '2026-10-01T17:00:00Z',
  home_score: 20, away_score: 17, game_type: 'REG' };
const prior = { game_id: 'prior', week: 3, kickoff_iso: '2026-09-25T17:00:00Z',
  home_score: 14, away_score: 10, game_type: 'REG' };
const sameWeekEarlier = { game_id: 'sameEarlier', week: 4, kickoff_iso: '2026-10-01T13:00:00Z',
  home_score: 14, away_score: 10, game_type: 'REG' };
const sameWeekLater = { game_id: 'sameLater', week: 4, kickoff_iso: '2026-10-01T20:00:00Z',
  home_score: null, away_score: null, game_type: 'REG' };
const filteredSchedule = H.historicalScheduleForTarget(
  { game_id: 'target', week: 4 }, { prior: { ...prior, week: 3 },
    target: { ...target, week: 4 }, sameEarlier: sameWeekEarlier, sameLater: sameWeekLater });
assert.deepEqual(Object.keys(filteredSchedule).sort(), ['prior', 'target'],
  'same-week games are excluded when no verified final timestamp is available');
assert.deepEqual(H.assertCutoff(target, target, { prior, target }, {
  targetGameId: 'target', targetKickoffIso: target.kickoff_iso,
  eligibleGameIds: ['prior'], cutoffWeek: 3, holdoutApplied: false,
}), { eligibleGameCount: 1, cutoffWeek: 3, holdoutApplied: false,
  sameWeekGamesExcludedForNoVerifiedFinalTime: [] });
assert.throws(() => H.assertCutoff(target, target, { prior, target }, {
  targetGameId: 'target', targetKickoffIso: target.kickoff_iso,
  eligibleGameIds: ['target'],
}), /ineligible game/);
assert.throws(() => H.assertCutoff(target, target, { prior, target, sameEarlier: sameWeekEarlier }, {
  targetGameId: 'target', targetKickoffIso: target.kickoff_iso,
  cutoffWeek: 4, eligibleGameIds: ['sameEarlier'],
}), /ineligible game/);
const holdoutTarget = { ...target, game_id: 'holdout', week: 11,
  kickoff_iso: '2026-11-15T18:00:00Z' };
const holdoutLeak = { ...prior, game_id: 'week11prior', week: 11,
  kickoff_iso: '2026-11-15T13:00:00Z' };
assert.throws(() => H.assertCutoff(holdoutTarget, holdoutTarget,
  { week11prior: holdoutLeak }, { targetGameId: 'holdout',
    targetKickoffIso: holdoutTarget.kickoff_iso, cutoffWeek: 10,
    eligibleGameIds: ['week11prior'] }), /ineligible game/);
assert.throws(() => H.assertCutoff(target, target, { prior, target,
  future: { game_id: 'future', week: 5, kickoff_iso: '2026-10-02T17:00:00Z', home_score: 1, away_score: 0, game_type: 'REG' } }, {
  targetGameId: 'target', targetKickoffIso: target.kickoff_iso,
  eligibleGameIds: ['future'],
}), /ineligible game/);

// Indexed historical lookups must preserve the exact non-indexed eligibility/audit result.
const injuryRow = { gsis_id: 'p', season: 2026, week: 4, report_status: null };
const rosterRow = { gsis_id: 'p', season: 2026, week: 4, team: 'A', status: 'ACT' };
const injuryIndex = new Map([['p|4|2026', [injuryRow]]]);
const rosterIndex = new Map([['p|4|2026', [rosterRow]]]);
assert.deepEqual(
  G.reconcileInjury({ injuriesRows: [injuryRow], rosterRows: [rosterRow],
    gsisId: 'p', week: 4, kickoffIso: target.kickoff_iso }),
  G.reconcileInjury({ injuriesRows: [injuryRow], rosterRows: [rosterRow],
    injuryIndex, rosterIndex, gsisId: 'p', week: 4, kickoffIso: target.kickoff_iso }),
);
const auditInput = { player: { gsis_id: 'p', position: 'WR', team: 'A', full_name: 'Player P', depth_rank: 1 },
  studyPlayer: { position: 'WR', fullGames: [{ game_id: 'prior', week: 3, team: 'A', stats: { receptions: 4 } }] },
  snapsByGame: { prior: [{ gsis_id: 'p', week: 3, position: 'WR', offense_pct: 0.8 }] },
  rosterHistory: [{ gsis_id: 'p', season: 2026, week: 3, team: 'A', status: 'ACT' }],
  injuriesRows: [injuryRow], rosterRows: [rosterRow], scheduleByGame: {},
  week: 4, kickoffIso: target.kickoff_iso };
const auditPlain = PlayerAudit.auditPlayer(auditInput);
const auditIndexed = PlayerAudit.auditPlayer({ ...auditInput,
  snapsByPlayer: new Map([['p', auditInput.snapsByGame.prior]]),
  rosterHistoryByPlayer: new Map([['p', auditInput.rosterHistory]]),
  injuryIndex, rosterIndex });
assert.deepEqual(auditIndexed, auditPlain);

const tendency = { n: 5, last5: [50, 60, 40, 70, 30], weightedMean: 50,
  mean: 50, median: 50, low: 30, high: 70, trend: 'unknown', roleChange: false };
const studyPlayer = { position: 'RB', fullGames: [50,60,40,70,30].map((value, i) => ({
  game_id: `g${i}`, week: i + 1, stats: { rushing_yards: value } })),
  tendencies: { rushing_yards: tendency }, _study: { defenseRanks: {} } };
const candidateArgs = { player: { gsis_id: 'p', full_name: 'Player P', position: 'RB', team: 'A' },
  prop: 'rushing_yards', studyPlayer, propTrust: {}, injury: { status: 'available', playable: true },
  gameCtx: { homeTeam: 'A', awayTeam: 'B' }, opponentTeam: 'B', weights: DEFAULT_WEIGHTS };
const regularCandidate = Picks.buildCandidate(candidateArgs);
const replayCandidate = Picks.buildCandidate({ ...candidateArgs, skipGoodUpto: true });
assert.ok(regularCandidate && replayCandidate);
assert.equal(replayCandidate.goodUpto, null);
assert.equal(replayCandidate.recommendedSide, regularCandidate.recommendedSide);
assert.deepEqual(replayCandidate.evidence, regularCandidate.evidence);
console.log('PASS replay grading, prior-week baseline updates, indexed-audit parity, non-ranking scan bypass, and strict cutoff tests');
