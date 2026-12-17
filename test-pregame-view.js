'use strict';
const assert = require('node:assert/strict');
const { pregamePickView } = require('./pregame-view');

const graded = { player: { gsis_id: 'p1' }, prop: 'receiving_yards', usualNumber: 55.5,
  gradedAt: '2026-12-21T00:00:00.000Z', actual: 71, hit: true, missLabel: null,
  candidateProps: [{ player: { gsis_id: 'p2' }, prop: 'receptions' }] };
const pregame = pregamePickView(graded);
for (const key of ['gradedAt','actual','hit','missLabel']) assert.equal(Object.hasOwn(pregame, key), false);
assert.deepEqual(pregame.candidateProps, graded.candidateProps);
assert.equal(graded.actual, 71, 'sanitizing the response must not mutate the durable graded record');
console.log('PASS pregame API view excludes postgame grading fields without mutating source');
