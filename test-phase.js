'use strict';

const assert = require('node:assert/strict');
const { phaseFor } = require('./phase');

assert.equal(phaseFor(3, 0), 'Study only');
assert.equal(phaseFor(8, 0), 'Practice');
assert.equal(phaseFor(14, 0), 'Final exam - method frozen');
assert.equal(phaseFor(15, 0), 'Live validation - awaiting first pregame freeze');
assert.equal(phaseFor(15, 1), 'Live validation - pregame freezes recorded');
assert.equal(phaseFor(18, 0), 'Live validation - awaiting first pregame freeze');
assert.equal(phaseFor(null, 0), 'Status unavailable');
console.log('PASS phase labels distinguish live validation from verified pregame freezes');
