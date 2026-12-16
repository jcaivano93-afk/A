'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Picks = require('../picks');
const Normalize = require('../normalize');
const Study = require('../study');

test('candidate catalog covers offensive, defensive, and special-teams positions', () => {
  for (const position of ['QB','RB','WR','TE','DL','DE','DT','LB','DB','CB','S','FS','SS','K','P']) {
    assert.ok(Array.isArray(Picks.PROPS_BY_POS[position]) && Picks.PROPS_BY_POS[position].length > 0, position);
  }
  assert.ok(Picks.PROPS_BY_POS.QB.includes('pass_tds'));
  assert.ok(Picks.PROPS_BY_POS.RB.includes('anytime_td'));
  assert.ok(Picks.PROPS_BY_POS.LB.includes('tackles_combined'));
  assert.ok(Picks.PROPS_BY_POS.DB.includes('def_interceptions'));
  assert.ok(Picks.PROPS_BY_POS.K.includes('fg_made'));
  assert.ok(Picks.PROPS_BY_POS.P.includes('punt_yards'));
});

test('normalizer maps available defensive and kicking source columns', () => {
  const [row] = Normalize.normalizeStats([{
    player_id: 'defender-1', def_sacks: 1, def_qb_hits: 2, def_tackles_solo: 4,
    def_tackles_with_assist: 3, def_tackles_for_loss: 1, def_pass_defended: 2,
    def_interceptions: 1, def_fumbles_forced: 1, def_fumble_recovered: 1,
    fg_made: 2, fg_att: 3, fg_long: 48, kicking_points: 8, pat_made: 2,
    pat_att: 2, punt_attempts: 1, punt_yards: 42, punt_avg: 42, punt_long: 42,
  }]);
  assert.equal(row.stats.sacks, 1);
  assert.equal(row.stats.qb_hits, 2);
  assert.equal(row.stats.tackles_solo, 4);
  assert.equal(row.stats.tackles_assisted, 3);
  assert.equal(row.stats.tackles_for_loss, 1);
  assert.equal(row.stats.passes_defended, 2);
  assert.equal(row.stats.def_interceptions, 1);
  assert.equal(row.stats.forced_fumbles, 1);
  assert.equal(row.stats.fumble_recoveries, 1);
  assert.equal(row.stats.fg_made, 2);
  assert.equal(row.stats.fg_att, 3);
  assert.equal(row.stats.fg_long, 48);
  assert.equal(row.stats.punt_yards, 42);
});

test('candidate confidence is shrunk toward the observed last-five hit rate', () => {
  const tendency = {
    n: 5, mean: 20, weightedMean: 100, last5: [0,0,0,0,0],
    last5Mean: 0, trend: 'steady', roleChange: false,
  };
  const studyPlayer = { tendencies: { passing_yards: tendency }, _study: { defenseRanks: {} } };
  const candidate = Picks.buildCandidate({
    player: { gsis_id: 'qb-1', team: 'AAA', position: 'QB' },
    prop: 'passing_yards', studyPlayer, propTrust: {}, injury: {},
    gameCtx: { homeTeam: 'BBB', awayTeam: 'AAA' }, opponentTeam: 'BBB',
    weights: { opp: 0, across: 0, setup: 0 },
  });
  assert.ok(candidate);
  assert.equal(candidate.last5HitRate, 0);
  assert.ok(candidate.chance < 0.65, `unexpectedly high chance: ${candidate.chance}`);
});

test('defensive and special-teams snap appearances preserve real zeroes', () => {
  const snapsByGame = {
    g1: [{ gsis_id: 'lb-1', position: 'LB', week: 1, defense_snaps: 20, defense_pct: 0.8, team: 'AAA' },
         { gsis_id: 'k-1', position: 'K', week: 1, st_snaps: 5, st_pct: 0.2, team: 'AAA' }],
    g2: [{ gsis_id: 'lb-1', position: 'LB', week: 2, defense_snaps: 22, defense_pct: 0.9, team: 'AAA' },
         { gsis_id: 'k-1', position: 'K', week: 2, st_snaps: 5, st_pct: 0.2, team: 'AAA' }],
    g3: [{ gsis_id: 'lb-1', position: 'LB', week: 3, defense_snaps: 21, defense_pct: 0.85, team: 'AAA' },
         { gsis_id: 'k-1', position: 'K', week: 3, st_snaps: 5, st_pct: 0.2, team: 'AAA' }],
  };
  const players = Study.buildPlayerTendencies({ stats: [], snapsByGame, scheduleByGame: {}, cutoffWeek: 3 });
  assert.equal(players['lb-1'].tendencies.tackles_combined.n, 3);
  assert.deepEqual(players['lb-1'].tendencies.tackles_combined.last5, [0,0,0]);
  assert.equal(players['k-1'].tendencies.fg_made.n, 3);
  assert.deepEqual(players['k-1'].tendencies.fg_made.last5, [0,0,0]);
});
