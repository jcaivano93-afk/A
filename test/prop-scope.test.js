'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PROPS_BY_POS, COUNT_PROPS } = require('../picks');

test('candidate markets cover offense, defense and special teams', () => {
  const props = Object.values(PROPS_BY_POS).flat();
  for (const prop of ['passing_tds','anytime_td','rushing_tds','receiving_tds','sacks','tackles_combined','defensive_interceptions','fg_made','punts','longest_completion','longest_rush']) {
    assert.ok(props.includes(prop), prop);
  }
  assert.deepEqual(Object.keys(PROPS_BY_POS).sort(), ['DB','DL','FB','K','LB','P','QB','RB','TE','WR']);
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
  for (const prop of ['completions', 'attempts', 'rush_attempts', 'receptions', 'interceptions', 'passing_tds', 'anytime_td', 'tackles_combined', 'sacks', 'fg_made', 'punts']) {
    assert.ok(COUNT_PROPS.has(prop), prop);
  }
});
