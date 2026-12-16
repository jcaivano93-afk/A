'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PROPS_BY_POS, COUNT_PROPS } = require('../picks');

test('candidate markets include offensive, TD, defensive and special-teams props', () => {
  const props = Object.values(PROPS_BY_POS).flat();
  assert.ok(props.some(prop => /td/i.test(prop)));
  assert.ok(props.includes('sacks'));
  assert.ok(props.includes('tackles_combined'));
  assert.ok(props.includes('def_interceptions'));
  assert.ok(props.includes('fg_made'));
  assert.ok(props.includes('punt_yards'));
  assert.ok(!props.includes('longest_completion'));
  assert.ok(!props.includes('longest_rush'));
  for (const position of ['QB','RB','WR','TE','DL','LB','DB','K','P']) {
    assert.ok(PROPS_BY_POS[position]?.length, position);
  }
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
