'use strict';
const assert = require('node:assert/strict');
const { pregamePickView, activePick, isVerifiedFrozenMatchup } = require('./pregame-view');
const { ACTIVE_RESEARCH_PROPS_BY_POS, isAllowedActiveResearchPropForPosition } = require('./prop-catalog');

const expectedActiveMarkets = {
  QB: ['passing_yards','rushing_yards'],
  RB: ['rushing_yards','receiving_yards','longest_reception'],
  FB: ['rushing_yards','receiving_yards','longest_reception'],
  WR: ['receiving_yards','receptions','longest_reception'],
  TE: ['receiving_yards','receptions','longest_reception'],
};
assert.deepEqual(ACTIVE_RESEARCH_PROPS_BY_POS, expectedActiveMarkets,
  'active market scope must stay aligned with the approved position-by-position list');

for (const [position, allowed] of Object.entries(expectedActiveMarkets)) {
  for (const market of allowed) assert.equal(isAllowedActiveResearchPropForPosition(position, market), true);
}
for (const [position, excluded] of Object.entries({
  QB: ['completions','attempts','interceptions','rush_attempts','passing_tds','longest_pass','longest_rush','anytime_td'],
  RB: ['rush_attempts','receptions','rush_rec_yards','targets','rushing_tds','receiving_tds','longest_rush','anytime_td'],
  FB: ['rush_attempts','receptions','rush_rec_yards','targets','rushing_tds','receiving_tds','longest_rush','anytime_td'],
  WR: ['targets','receiving_tds','anytime_td'],
  TE: ['targets','receiving_tds','anytime_td'],
  DL: ['sacks'],
  LB: ['sacks'],
  DB: ['sacks'],
  K: ['fg_made','xp_made'],
})) {
  for (const market of excluded) assert.equal(isAllowedActiveResearchPropForPosition(position, market), false,
    `${position} ${market} must remain research-only`);
}

const graded = { player: { gsis_id: 'p1', position: 'RB' }, prop: 'receiving_yards', usualNumber: 55.5,
  gradedAt: '2026-12-21T00:00:00.000Z', actual: 71, hit: true, missLabel: null,
  candidateProps: [{ player: { gsis_id: 'p2', position: 'RB' }, prop: 'rushing_yards' }] };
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
console.log('PASS strict active market allowlist and pregame API view integrity');
