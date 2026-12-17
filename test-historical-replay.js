'use strict';
const assert = require('node:assert/strict');
const H = require('./historical-replay');

const candidate = (side = 'over') => ({
  usualNumber: 50.5, recommendedSide: side, last5: [55, 60, 40, 70, 30],
  evidence: { over: { season: { rate: 0.6 } }, under: { season: { rate: 0.4 } } },
});
assert.equal(H.gradeCandidate(candidate('over'), 60).model_recommended.status, 'hit');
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
const split = H.groupedSummaries([
  { recommendedSide: 'over', position: 'WR', prop: 'receiving_yards',
    candidateRank: 1, outcomes: { model_recommended: { status: 'hit' } } },
  { recommendedSide: 'under', position: 'RB', prop: 'rushing_yards',
    candidateRank: 1, outcomes: { model_recommended: { status: 'miss' } } },
], row => row.recommendedSide);
assert.equal(split.over.allCandidates.hits, 1);
assert.equal(split.under.allCandidates.misses, 1);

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
  future: { game_id: 'future', kickoff_iso: '2026-10-02T17:00:00Z', home_score: 1, away_score: 0, game_type: 'REG' } }, {
  targetGameId: 'target', targetKickoffIso: target.kickoff_iso,
  eligibleGameIds: ['future'],
}), /ineligible game/);
console.log('PASS retrospective historical replay grading, coverage denominators, and strict cutoff tests');
