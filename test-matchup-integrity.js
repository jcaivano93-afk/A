'use strict';

const assert = require('node:assert/strict');
const { buildAllProps } = require('./matchup');

const props = buildAllProps({
  player: { gsis_id: 'receiver' },
  sp: {
    position: 'WR',
    tendencies: {
      receiving_yards: {
        last5: [20, null, 10], last5Mean: 15, mean: 15, weightedMean: 15,
        median: 15, low: 10, high: 20, n: 2, last5N: 2,
        last5AppearanceN: 3, trend: 'unknown', roleChange: false,
      },
    },
  },
  pick: {},
  study: { propTrust: {} },
});
const receiving = props.find(p => p.prop === 'receiving_yards');
assert.equal(receiving.usual, 15, 'reference line must use known observations only');
assert.equal(receiving.hitRate, 0.5, 'unknown appearance must not enter the hit-rate denominator');
assert.deepEqual(receiving.last5, [20, null, 10], 'displayed history must preserve the missing appearance');
assert.equal(receiving.last5N, 2);
assert.equal(receiving.last5AppearanceN, 3);

const unknownProps = buildAllProps({
  player: { gsis_id: 'unknown' },
  sp: {
    position: 'WR',
    tendencies: {
      receiving_yards: {
        last5: [null, null], last5Mean: null, mean: 20, weightedMean: 20,
        median: 20, low: 20, high: 20, n: 3, last5N: 0,
        last5AppearanceN: 2, trend: 'unknown', roleChange: false,
      },
    },
  },
  pick: {},
  study: { propTrust: {} },
});
const noRecentData = unknownProps.find(p => p.prop === 'receiving_yards');
assert.equal(noRecentData.usual, null, 'no known recent observations must not fall back to an invented line');
assert.equal(noRecentData.chance, null, 'no known recent observations must not produce a recent hit-rate probability');
assert.equal(noRecentData.hitRate, null);

const noTdData = buildAllProps({
  player: { gsis_id: 'unknown-td' },
  sp: {
    position: 'WR',
    tendencies: {
      anytime_td: {
        last5: [null, null], last5Mean: null, mean: 0.4, weightedMean: 0.4,
        median: 0, low: 0, high: 1, n: 2, last5N: 0,
        last5AppearanceN: 2, trend: 'unknown', roleChange: false,
      },
    },
  },
  pick: {},
  study: { propTrust: {} },
});
const noTdRecent = noTdData.find(p => p.prop === 'anytime_td');
assert.equal(noTdRecent.chance, null, 'missing TD observations must not be shown as a neutral 50% chance');
assert.equal(noTdRecent.hitRate, null);

console.log('PASS matchup missing-vs-zero tests');
