'use strict';
const assert = require('node:assert/strict');
const { wilsonLowerBound, sideEvidence, rankCandidates } = require('./candidate-ranking');

const fiveOfFive = wilsonLowerBound(5, 5);
const fourOfFive = wilsonLowerBound(4, 5);
assert.ok(fiveOfFive > fourOfFive, 'Wilson lower bound must account for sample uncertainty');

const ev = sideEvidence([12, 12, 8, null, 12], 10, 'over');
assert.deepEqual({ hits: ev.hits, misses: ev.misses, pushes: ev.pushes, n: ev.n, missing: ev.missing },
  { hits: 3, misses: 1, pushes: 0, n: 4, missing: 1 });

const a = { player: { name: 'A' }, recommendedSide: 'over',
  evidence: { over: { recent: { wilsonLower: 0.38, rate: 0.8, n: 4 }, season: { wilsonLower: 0.42, rate: 0.7, n: 20 } } },
  defenseRank: { rank: 32 } };
const b = { player: { name: 'B' }, recommendedSide: 'over',
  evidence: { over: { recent: { wilsonLower: 0.56, rate: 1, n: 5 }, season: { wilsonLower: 0.25, rate: 0.55, n: 20 } } },
  defenseRank: { rank: 1 } };
assert.deepEqual(rankCandidates([a, b]).map(x => x.player.name), ['B', 'A'],
  'recent evidence confidence leads; matchup rank cannot change candidate order');
assert.deepEqual(rankCandidates([a, b], 'over').map(x => x.player.name), ['B', 'A']);

const noEvidence = { player: { name: 'C' }, recommendedSide: 'over', evidence: {} };
assert.equal(rankCandidates([a, noEvidence])[1].player.name, 'C');
console.log('PASS candidate ranking uses transparent historical confidence bounds and ignores matchup ranks');
