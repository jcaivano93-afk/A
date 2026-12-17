'use strict';
const assert = require('node:assert/strict');
const P = require('./picks');

assert.equal(P.usualNumber([0, 0, 0, 0, 0], 'receiving_yards'), 0,
  'zero-yard receiving history must not manufacture a positive line');
assert.equal(P.usualNumber([0, 0, 0, 0, 0], 'passing_tds'), 0.5,
  'count props use a half-unit line when the median is zero');
assert.equal(P.rawChanceOver('receiving_yards', 50, { last5: [100, 100, 0, 0, 0] }), 4 / 9,
  'side rate must be smoothed from actual last-five outcomes');
assert.equal(P.rawChanceOver('receiving_yards', 20, { last5: [10, 10, 20, 30, 40] }), 0.5,
  'pushes must be excluded from both side probabilities');
assert.equal(P.rawChanceUnder('receiving_yards', 20, { last5: [10, 10, 20, 30, 40] }), 0.5,
  'under probability must exclude pushes rather than count them as wins');
assert.equal(P.rawChanceOver('receiving_yards', 50, { last5: [null, 100] }), 0.6,
  'unknown last-five entries must not be converted into zero-production games');
assert.ok(Math.abs(P.anytimeTdChance({ last5: [null, 0, 0] }) - (1 / 3)) < 1e-12,
  'unknown touchdown observations must not be counted as zero-touchdown games');
assert.equal(P.rawChanceOver('receiving_yards', 50, { last5: [null, null] }), null,
  'no known observations must produce an unknown probability, not 50%');
assert.equal(P.anytimeTdChance({ last5: [null, null] }), null,
  'no known touchdown observations must remain unknown');
assert.equal(P.blendWithTrust(null, {}, 'receiving_yards'), null,
  'trust adjustment must not turn an unknown rate into a numeric probability');
assert.equal(P.anytimeTdChance({ last5: [0, 0, 0, 0, 0] }), 2 / 9,
  'TD probability must not be inferred as near-certain from a faulty mean');

const rejected = P.buildCandidate({
  player: { position: 'WR', team: 'AAA' },
  prop: 'receiving_yards',
  studyPlayer: { tendencies: { receiving_yards: { n: 5, last5: [0, 0, 0, 0, 0] } } },
});
assert.equal(rejected, null, 'zero-production players must be rejected');

const zeroSackCandidate = P.buildCandidate({
  player: { position: 'DL', team: 'AAA' },
  prop: 'sacks',
  studyPlayer: { tendencies: { sacks: { n: 5, last5: [0, 0, 0, 0, 0] } } },
});
assert.equal(zeroSackCandidate, null,
  'defenders with no sacks in their last five appearances must not dominate the slate as automatic unders');

const partialTdModel = P.buildCandidate({
  player: { gsis_id: 'td-player', position: 'RB', team: 'AAA' },
  prop: 'anytime_td',
  studyPlayer: {
    _study: { defenseRanks: {} },
    tendencies: {
      anytime_td: { n: 5, last5: [1, 0, 1, 0, 1], mean: 0.6, weightedMean: 0.6, trend: 'unknown', roleChange: false,
        byType: { rush: { weightedMean: 0.4 }, pass: null } },
      rush_attempts: { n: 5, last5: [5, 5, 5, 5, 5], mean: 5, weightedMean: 5, trend: 'steady', roleChange: false },
    },
  },
  propTrust: {},
  injury: {},
  gameCtx: {},
  opponentTeam: 'BBB',
  tdContext: { tdDefense: {}, teamTendency: {}, redZone: {}, leagueAvg: {} },
  weights: require('./tuning').DEFAULT_WEIGHTS,
});
assert.equal(partialTdModel.tdModel, 'historical-frequency-only',
  'split TD model must not treat a missing production type as zero');

assert.equal(partialTdModel.marketType, 'yes_no');
assert.equal(partialTdModel.recommendedSide, 'yes',
  'anytime touchdown must be a yes/no scorer signal, never an under recommendation');
const noTdSignal = P.buildCandidate({
  player: { gsis_id: 'no-td-player', position: 'WR', team: 'AAA' },
  prop: 'anytime_td',
  studyPlayer: {
    _study: { defenseRanks: {} },
    tendencies: { anytime_td: { n: 5, last5: [0,0,0,0,0], mean: 0, weightedMean: 0,
      byType: { rush: { weightedMean: 0 }, pass: { weightedMean: 0 } } } },
  },
  propTrust: {}, injury: {}, gameCtx: {}, opponentTeam: 'BBB', tdContext: null,
  weights: require('./tuning').DEFAULT_WEIGHTS,
});
assert.equal(noTdSignal, null,
  'a low anytime-TD frequency must not be emitted as an invalid under market');


console.log('PASS pick-engine regression tests');
