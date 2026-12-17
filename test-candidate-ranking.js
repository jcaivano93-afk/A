'use strict';
const assert = require('node:assert/strict');
const { wilsonLowerBound, sideEvidence, rankCandidates, rankAgainstPeerBaseline, peerRateSummary } = require('./candidate-ranking');
const P = require('./picks');
const T = require('./tuning');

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
  'legacy historical-consistency ordering remains available for comparison');
assert.deepEqual(rankCandidates([a, b], 'over').map(x => x.player.name), ['B', 'A']);
const noEvidence = { player: { name: 'C' }, recommendedSide: 'over', evidence: {} };
assert.equal(rankCandidates([a, noEvidence])[1].player.name, 'C');

const studyPlayers = { target: { position: 'WR', tendencies: { receiving_yards: { last5: [100,100,100,100,100] } },
  fullGames: Array.from({ length: 10 }, (_, i) => ({ stats: { receiving_yards: 100 } })) } };
for (let i = 0; i < 20; i++) {
  studyPlayers[`peer-${i}`] = { position: 'WR',
    tendencies: { receiving_yards: { last5: [10,20,30,40,45] } },
    fullGames: Array.from({ length: 10 }, (_, j) => ({ stats: { receiving_yards: [10,20,30,40,45,15,25,35,42,48][j] } })) };
}
const strong = { player: { gsis_id: 'target', position: 'WR', full_name: 'Strong WR' },
  position: 'WR', prop: 'receiving_yards', usualNumber: 50, recommendedSide: 'over',
  evidence: { over: { recent: { n: 5, hits: 5, rate: 1 }, season: { n: 10, hits: 9, rate: 0.9 } } } };
const weak = { player: { gsis_id: 'target', position: 'WR', full_name: 'Weak WR' },
  position: 'WR', prop: 'receiving_yards', usualNumber: 50, recommendedSide: 'over',
  evidence: { over: { recent: { n: 5, hits: 2, rate: 0.4 }, season: { n: 10, hits: 4, rate: 0.4 } } } };
const peerSummary = peerRateSummary(strong, studyPlayers, 'season');
assert.equal(peerSummary.players, 20, 'candidate must be excluded from its own peer group');
assert.equal(peerSummary.meanRate, 0, 'peer rates must use the candidate exact threshold');
const ranked = rankAgainstPeerBaseline([weak, strong], studyPlayers);
assert.equal(ranked[0].player.full_name, 'Strong WR');
assert.equal(ranked[0].candidateRank, 1);
assert.ok(ranked[0].conservativeEdge > 0);
assert.equal(ranked[1].candidateRank, null);
assert.equal(ranked[1].rankingStatus, 'no_positive_peer_relative_edge');

const noPeers = rankAgainstPeerBaseline([{
  player: { gsis_id: 'alone', position: 'QB', full_name: 'Alone QB' },
  position: 'QB', prop: 'longest_pass', usualNumber: 30, recommendedSide: 'over',
  evidence: { over: { recent: { n: 5, rate: 1 }, season: { n: 10, rate: 0.9 } } },
}], { alone: { position: 'QB', fullGames: [] } });
assert.equal(noPeers[0].candidateRank, null);
assert.equal(noPeers[0].rankingStatus, 'insufficient_peer_evidence');

const tdStudy = { tdTarget: { position: 'RB', fullGames: [], tendencies: {} } };
for (let i = 0; i < 20; i++) {
  tdStudy[`td-peer-${i}`] = { position: 'RB',
    tendencies: { anytime_td: { last5: [0,0,0,0,0] } },
    fullGames: Array.from({ length: 10 }, () => ({ stats: { anytime_td: 0 } })) };
}
const tdYes = rankAgainstPeerBaseline([{
  player: { gsis_id: 'tdTarget', position: 'RB', full_name: 'TD Yes Candidate' },
  position: 'RB', prop: 'anytime_td', marketType: 'yes_no', usualNumber: 0.5,
  recommendedSide: 'yes',
  evidence: { over: { recent: { n: 5, hits: 5, rate: 1 }, season: { n: 10, hits: 9, rate: 0.9 } } },
}], tdStudy);
assert.equal(tdYes[0].rankingGroup, 'RB|anytime_td|yes');
assert.equal(tdYes[0].candidateRank, 1,
  'yes-only touchdown scorer signals must use over-side evidence without creating an under market');


const lowVolume = P.buildCandidate({
  player: { gsis_id: 'low-volume-qb', full_name: 'Low Volume QB', position: 'QB', team: 'AAA' },
  prop: 'passing_yards',
  studyPlayer: {
    _study: { defenseRanks: {} }, position: 'QB', fullGames: [60,70,80,90,100].map((yards, i) => ({
      week: i + 1, stats: { passing_yards: yards },
    })),
    tendencies: {
      passing_yards: { n: 5, last5: [60,70,80,90,100], mean: 80, weightedMean: 80,
        last5Mean: 80, trend: 'steady', roleChange: false },
      attempts: { n: 5, last5: [10,10,10,10,10], mean: 10, weightedMean: 10 },
    },
  },
  propTrust: {}, injury: {}, defenseRankByProp: null, gameCtx: {}, tdContext: null,
  opponentTeam: 'BBB', weights: T.DEFAULT_WEIGHTS,
});
assert.ok(lowVolume, 'candidate generation must not silently exclude a player solely for an unvalidated attempts/mean cutoff');

console.log('PASS matched peer-baseline ranking, candidate self-exclusion, exact-threshold comparisons, and legacy rank compatibility');
