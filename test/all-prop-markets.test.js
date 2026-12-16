'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PROPS_BY_POS, normalizePosition } = require('../prop-catalog');
const { normalizeStats, normalizeSnaps } = require('../normalize');
const { buildPlayerTendencies } = require('../study');

test('market catalog covers offensive, defensive, kicking and punting positions', () => {
  for (const pos of ['QB','RB','WR','TE','DL','LB','DB','K','P']) {
    assert.ok(Array.isArray(PROPS_BY_POS[pos]) && PROPS_BY_POS[pos].length > 0, pos);
  }
  assert.ok(PROPS_BY_POS.QB.includes('passing_tds'));
  assert.ok(PROPS_BY_POS.LB.includes('tackles_combined'));
  assert.ok(PROPS_BY_POS.DB.includes('defensive_interceptions'));
  assert.ok(PROPS_BY_POS.K.includes('fg_made'));
  assert.ok(PROPS_BY_POS.P.includes('punts'));
});

test('defensive position aliases normalize without changing player identity', () => {
  assert.equal(normalizePosition('DE'), 'DL');
  assert.equal(normalizePosition('OLB'), 'LB');
  assert.equal(normalizePosition('CB'), 'DB');
  const [row] = normalizeStats([{ player_id: 'gsis-def-1', position: 'DE', def_sacks: 2, solo_tackles: 5, assist_tackles: 3, def_interceptions: 1, pass_defended: 4 }]);
  assert.equal(row.gsis_id, 'gsis-def-1');
  assert.equal(row.position, 'DL');
  assert.equal(row.stats.sacks, 2);
  assert.equal(row.stats.tackles_solo, 5);
  assert.equal(row.stats.tackles_assists, 3);
  assert.equal(row.stats.defensive_interceptions, 1);
  assert.equal(row.stats.passes_defended, 4);
});

test('defensive and special-teams snap appearances preserve zero-stat games', () => {
  const snaps = normalizeSnaps([
    { gsis_id: 'def-1', position: 'DE', week: 1, def_snaps: 42 },
    { gsis_id: 'k-1', position: 'K', week: 1, st_snaps: 8 },
    { gsis_id: 'p-1', position: 'P', week: 1, st_snaps: 12 },
  ]);
  const study = buildPlayerTendencies({ stats: [], snapsByGame: { game1: snaps }, scheduleByGame: {}, cutoffWeek: 1 });
  assert.equal(study['def-1'].tendencies.sacks.n, 1);
  assert.deepEqual(study['def-1'].tendencies.sacks.last5, [0]);
  assert.equal(study['k-1'].tendencies.fg_made.n, 1);
  assert.equal(study['p-1'].tendencies.punts.n, 1);
});
