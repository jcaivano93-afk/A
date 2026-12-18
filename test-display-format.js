'use strict';
const assert = require('node:assert/strict');
const { formatLastFive } = require('./display-format');

assert.equal(formatLastFive([0, 2, 0, 4, 1]), '0 / 2 / 0 / 4 / 1', 'real zero production must remain zero');
assert.equal(formatLastFive([0, '', 3, '   ', null]), '0 / ? / 3 / ? / ?', 'empty and null observations must be visibly missing');
assert.equal(formatLastFive([undefined, 1, 2, 3, 4]), '? / 1 / 2 / 3 / 4');
assert.equal(formatLastFive([]), '—', 'an empty sample is not a five-game zero sample');
assert.equal(formatLastFive(null), '—');
console.log('PASS explicit missing-value and zero-preserving last-five display');
