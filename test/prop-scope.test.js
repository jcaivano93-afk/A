'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PROPS_BY_POS, COUNT_PROPS } = require('../picks');

test('candidate markets exclude TD, defensive and longest completion/rush props', () => {
  const props = Object.values(PROPS_BY_POS).flat();
  assert.ok(!props.some(prop => /td/i.test(prop)));
  assert.ok(!props.includes('sacks'));
  assert.ok(!props.includes('longest_completion'));
  assert.ok(!props.includes('longest_rush'));
  assert.deepEqual(Object.keys(PROPS_BY_POS).sort(), ['QB', 'RB', 'TE', 'WR']);
});

test('offensive reception markets and longest reception are available by position', () => {
  assert.ok(PROPS_BY_POS.RB.includes('receptions'));
  assert.ok(PROPS_BY_POS.RB.includes('longest_reception'));
  assert.ok(PROPS_BY_POS.WR.includes('receptions'));
  assert.ok(PROPS_BY_POS.WR.includes('longest_reception'));
  assert.ok(PROPS_BY_POS.TE.includes('receptions'));
  assert.ok(PROPS_BY_POS.TE.includes('longest_reception'));
  assert.ok(PROPS_BY_POS.QB.includes('completions'));
  assert.ok(PROPS_BY_POS.QB.includes('attempts'));
});

test('count-based offensive markets use count distributions', () => {
  for (const prop of ['completions', 'attempts', 'rush_attempts', 'receptions', 'interceptions']) {
    assert.ok(COUNT_PROPS.has(prop), prop);
  }
});
