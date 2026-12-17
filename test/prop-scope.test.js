'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PROPS_BY_POS, ACTIVE_RESEARCH_PROPS_BY_POS, isAllowedActiveResearchPropForPosition, COUNT_PROPS } = require('../prop-catalog');
const { buildCandidate } = require('../picks');

test('the source-stat catalog retains supported markets for research', () => {
  const props = Object.values(PROPS_BY_POS).flat();
  for (const prop of ['passing_tds','anytime_td','rushing_tds','receiving_tds','sacks','fg_made','xp_made','longest_pass','longest_rush','targets']) {
    assert.ok(props.includes(prop), prop);
  }
  assert.deepEqual(Object.keys(PROPS_BY_POS).sort(), ['DB','DL','FB','K','LB','QB','RB','TE','WR']);
  for (const position of ['DL','LB','DB']) assert.deepEqual(PROPS_BY_POS[position], ['sacks']);
  assert.equal(PROPS_BY_POS.P, undefined);
});


test('active recommendation scope matches the approved narrowed prop workflow', () => {
  assert.deepEqual(Object.keys(ACTIVE_RESEARCH_PROPS_BY_POS).sort(), ['FB','QB','RB','TE','WR']);
  for (const [position, props] of Object.entries(ACTIVE_RESEARCH_PROPS_BY_POS)) {
    for (const prop of props) assert.equal(isAllowedActiveResearchPropForPosition(position, prop), true, position + ':' + prop);
  }
  for (const [position, props] of Object.entries({
    QB: ['passing_tds','anytime_td','longest_pass','longest_rush'],
    RB: ['rushing_tds','receiving_tds','anytime_td','longest_rush','targets'],
    WR: ['receiving_tds','anytime_td','targets'],
    TE: ['receiving_tds','anytime_td','targets'],
    DL: ['sacks'], LB: ['sacks'], DB: ['sacks'], K: ['fg_made','fg_attempts','xp_made','xp_attempts'],
  })) {
    for (const prop of props) assert.equal(isAllowedActiveResearchPropForPosition(position, prop), false, position + ':' + prop);
  }
  assert.equal(isAllowedActiveResearchPropForPosition('DE', 'sacks'), false);
  assert.equal(isAllowedActiveResearchPropForPosition('QB', 'longest_completion'), false);
});

test('excluded markets cannot bypass the active scope through direct candidate construction', () => {
  for (const [position, prop] of [['RB','anytime_td'],['QB','longest_pass'],['RB','longest_rush'],['DL','sacks'],['K','fg_made']]) {
    const candidate = buildCandidate({ player: { position, team: 'AAA' }, prop,
      studyPlayer: { tendencies: { [prop]: { n: 5, last5: [1,1,1,1,1], mean: 1, weightedMean: 1 } } } });
    assert.equal(candidate, null, position + ':' + prop + ' must not become a recommendation');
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
  for (const prop of ['completions', 'attempts', 'rush_attempts', 'receptions', 'targets', 'interceptions', 'passing_tds', 'rushing_tds', 'receiving_tds', 'anytime_td', 'sacks', 'fg_made', 'fg_attempts', 'xp_made', 'xp_attempts']) {
    assert.ok(COUNT_PROPS.has(prop), prop);
  }
});
