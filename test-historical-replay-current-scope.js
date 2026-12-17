'use strict';
const assert = require('node:assert/strict');
const H = require('./historical-replay-current-scope');
const W = require('./walk-forward');

const candidate = (position, prop, line = 50.5, side = 'over') => ({
  player: { position }, prop, usualNumber: line, recommendedSide: side,
  last5: [55, 60, 40, 70, 30],
  evidence: {
    over: { recent: { rate: 0.6, wilsonLower: 0.3 }, season: { rate: 0.6, wilsonLower: 0.3 } },
    under: { recent: { rate: 0.4, wilsonLower: 0.1 }, season: { rate: 0.4, wilsonLower: 0.1 } },
  },
});
const allowed = [
  candidate('QB', 'passing_yards'), candidate('QB', 'rushing_yards'),
  candidate('RB', 'rushing_yards'), candidate('RB', 'receiving_yards'),
  candidate('RB', 'longest_reception'), candidate('WR', 'receiving_yards'),
  candidate('WR', 'receptions'), candidate('WR', 'longest_reception'),
  candidate('TE', 'receiving_yards'), candidate('TE', 'receptions'),
  candidate('TE', 'longest_reception'),
];
const excluded = [
  candidate('QB', 'passing_tds'), candidate('QB', 'completions'),
  candidate('RB', 'rushing_tds'), candidate('RB', 'targets'),
  candidate('WR', 'targets'), candidate('TE', 'receiving_tds'),
  candidate('RB', 'longest_rush'), candidate('QB', 'longest_pass'),
  candidate('DL', 'sacks'), candidate('K', 'fg_made'),
];
assert.equal(H.filterActiveCandidates([...allowed, ...excluded]).length, allowed.length);
assert.deepEqual(H.filterActiveCandidates([...allowed, ...excluded]).map(x => x.prop),
  allowed.map(x => x.prop), 'only current ACTIVE_RESEARCH_PROPS_BY_POS markets are replayed');

const graded = H.gradeCandidate(candidate('WR', 'receiving_yards'), 60);
assert.equal(graded.model_recommended.status, 'hit');
assert.equal(H.gradeCandidate(candidate('WR', 'receiving_yards'), 50.5).model_recommended.status, 'push');
assert.equal(H.gradeCandidate(candidate('WR', 'receiving_yards'), null).model_recommended.status, 'missing_actual');
assert.equal(H.gradeCandidate(candidate('WR', 'receiving_yards', 50.5, 'under'), 60).model_recommended.status, 'miss');

assert.equal(H.completed({ home_score: 0, away_score: 0 }), true);
assert.equal(H.completed({ home_score: '', away_score: '' }), false);
const target = { game_id: 'target', week: 3, kickoff_iso: '2026-09-20T17:00:00.000Z' };
const prior = { game_id: 'prior', week: 2, kickoff_iso: '2026-09-13T17:00:00.000Z',
  home_score: 20, away_score: 17, game_type: 'REG' };
const sameWeek = { game_id: 'same-week', week: 3, kickoff_iso: '2026-09-20T13:00:00.000Z',
  home_score: 10, away_score: 7, game_type: 'REG' };
assert.deepEqual(Object.keys(H.historicalScheduleForTarget(target,
  { target, prior, 'same-week': sameWeek })).sort(), ['prior', 'target'],
  'same-week games remain excluded absent verified final timestamps');
assert.doesNotThrow(() => H.assertCutoff(target, target, { target, prior }, {
  targetGameId: 'target', targetKickoffIso: target.kickoff_iso,
  cutoffWeek: 2, eligibleGameIds: ['prior'],
}));
assert.throws(() => H.assertCutoff(target, target, { target, prior, sameWeek }, {
  targetGameId: 'target', targetKickoffIso: target.kickoff_iso,
  cutoffWeek: 3, eligibleGameIds: ['same-week'],
}), /ineligible game/);
assert.equal(W.gradeSide(0, 0.5, 'under').status, 'hit',
  'a zero actual is a valid numeric outcome');
assert.equal(W.gradeSide(null, 0.5, 'under').status, 'missing_actual');
const empty = H.aggregate([]);
assert.equal(empty.model_recommended.allCandidates.candidates, 0);
assert.equal(empty.model_recommended.allCandidates.hitRate, null);
assert.equal(empty.always_under.allCandidates.graded, 0);
console.log('PASS current-scope retrospective replay: market allowlist, grading, cutoff, missing/zero and empty coverage');
