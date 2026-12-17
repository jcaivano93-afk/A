'use strict';
const assert = require('node:assert/strict');
const { pregamePickView, activePick, isVerifiedFrozenMatchup } = require('./pregame-view');

const graded = { player: { gsis_id: 'p1', position: 'RB' }, prop: 'receiving_yards', usualNumber: 55.5,
  gradedAt: '2026-12-21T00:00:00.000Z', actual: 71, hit: true, missLabel: null,
  candidateProps: [{ player: { gsis_id: 'p2', position: 'RB' }, prop: 'receptions' }] };
const pregame = pregamePickView(graded);
for (const key of ['gradedAt','actual','hit','missLabel']) assert.equal(Object.hasOwn(pregame, key), false);
assert.deepEqual(pregame.candidateProps, graded.candidateProps);
assert.equal(graded.actual, 71, 'sanitizing the response must not mutate the durable graded record');

const legacyOutOfScope = { player: { gsis_id: 'p3', position: 'RB' }, prop: 'anytime_td',
  candidateProps: [
    { player: { gsis_id: 'p3', position: 'RB' }, prop: 'anytime_td' },
    { player: { gsis_id: 'p3', position: 'RB' }, prop: 'rushing_yards' },
    { player: { gsis_id: 'p4', position: 'WR' }, prop: 'receiving_tds' },
  ], gradedAt: '2026-12-21T00:00:00.000Z', actual: 1, hit: true };
const filteredLegacy = activePick(legacyOutOfScope);
assert.equal(filteredLegacy.prop, 'rushing_yards', 'an excluded selected pick falls back only to an allowed historical candidate');
assert.deepEqual(filteredLegacy.candidateProps.map(x => x.prop), ['rushing_yards']);
assert.equal(legacyOutOfScope.prop, 'anytime_td', 'filtering must not mutate the immutable frozen record');
assert.equal(pregamePickView({ player: { gsis_id: 'p5', position: 'RB' }, prop: 'anytime_td' }), null,
  'a legacy frozen pick with no in-scope candidate is hidden from recommendation views');

assert.equal(isVerifiedFrozenMatchup({ contextPolicy: 'target-specific-v2', pregameCutoff: {
  targetGameId: 'g1', sourceAsOfKickoff: true
} }), true);
assert.equal(isVerifiedFrozenMatchup({ contextPolicy: 'target-specific-v2', pregameCutoff: {
  targetGameId: 'g1', sourceAsOfKickoff: false
} }), false);
assert.equal(isVerifiedFrozenMatchup({ pregameCutoff: {
  targetGameId: 'g1', sourceAsOfKickoff: true
} }), false, 'legacy frozen matchup snapshots must not be treated as verified');
console.log('PASS pregame API views strip grading fields and reject legacy matchup snapshots');
