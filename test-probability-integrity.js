'use strict';
const assert = require('node:assert/strict');
const P = require('./picks');
const T = require('./tuning');
const Tune = require('./tune');
const M = require('./matchup');

assert.equal(P.blendWithTrust(0.8, { receiving_yards: { trust: 0.99 } }, 'receiving_yards'), 0.8,
  'prop hit-rate trust must not distort a historical side rate');
assert.equal(P.blendWithTrust(0.2, { receiving_yards: { trust: 0.01 } }, 'receiving_yards'), 0.2);
assert.deepEqual(T.DEFAULT_WEIGHTS, { opp: 0, across: 0, setup: 0 },
  'unvalidated matchup factors must have no default influence');
assert.equal(T.adjustedProjection({ base: 100, weights: T.DEFAULT_WEIGHTS,
  oppF: 1.4, acrF: 1.4, setF: 1.4 }), 100);
assert.equal(T.chanceUnder({ pick: { recommendedSide: 'under', chance: 0.2, chanceUnder: 0.73 } }), 0.73,
  'legacy evaluator must select the under-side rate for an under pick');
assert.equal(T.chanceUnder({ pick: { recommendedSide: 'over', chance: 0.73, chanceUnder: 0.2 } }), 0.73,
  'legacy evaluator must select the over-side rate for an over pick');
assert.equal(T.sweepWeights().disabled, true);
assert.equal(T.fitWeights().disabled, true);
assert.equal(Tune.loadWeights(), null, 'legacy weights files must not re-enable unvalidated matchup factors');
assert.equal(Tune.fit().disabled, true);
assert.equal(Tune.rollingCV().disabled, true);
assert.equal(P.labelFor(0.70), 'High historical rate');

const combined = M.combineProbabilities([
  { gameId: 'g1', chance: 0.7 }, { gameId: 'g2', chance: 0.6 },
]);
assert.equal(combined.disabled, true);
assert.equal(combined.combined, null);
assert.match(combined.warning, /not calibrated forward probabilities/);
console.log('PASS historical-rate labeling, disabled calibration, matchup weights and tuning safeguards');
