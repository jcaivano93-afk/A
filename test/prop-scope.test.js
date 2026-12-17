'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PROPS_BY_POS, COUNT_PROPS } = require('../picks');

test('candidate markets cover requested offense, TD, kicker and sack markets', () => {
  const props = Object.values(PROPS_BY_POS).flat();
  for (const prop of ['passing_tds','anytime_td','rushing_tds','receiving_tds','sacks','fg_made','xp_made','longest_pass','longest_rush','targets']) {
    assert.ok(props.includes(prop), prop);
  }
  assert.deepEqual(Object.keys(PROPS_BY_POS).sort(), ['DB','DL','FB','K','LB','QB','RB','TE','WR']);
  for (const position of ['DL','LB','DB']) assert.deepEqual(PROPS_BY_POS[position], ['sacks']);
  assert.equal(PROPS_BY_POS.P, undefined);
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
  for (const prop of ['completions', 'attempts', 'rush_attempts', 'receptions', 'targets', 'interceptions', 'passing_tds', 'rushing_tds', 'receiving_tds', 'anytime_td', 'sacks', 'fg_made', 'fg_attempts', 'xp_made', 'xp_attempts']) {
    assert.ok(COUNT_PROPS.has(prop), prop);
  }
});
