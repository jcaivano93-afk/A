'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeRosters } = require('../normalize');

test('daily nflverse depth chart schema joins by player_gsis_id and pos_abb', () => {
  const [row] = normalizeRosters({
    rosters: [{ gsis_id: 'player-1', position: 'WR', team: 'AAA', week: 16, season: 2026 }],
    depthCharts: [{ dt: '2026-12-18T12:00:00Z', player_gsis_id: 'player-1', pos_abb: 'WR', pos_rank: 1, team: 'AAA' }],
    week: 16, kickoffIso: '2026-12-20T18:00:00Z',
  });
  assert.equal(row.depth_rank, 1);
});

test('legacy weekly depth chart schema remains supported', () => {
  const [row] = normalizeRosters({
    rosters: [{ gsis_id: 'player-2', position: 'RB', team: 'BBB', week: 16, season: 2026 }],
    depthCharts: [{ dt: '2026-12-18T12:00:00Z', gsis_id: 'player-2', position: 'RB', depth_team: 2, team: 'BBB', week: 16 }],
    week: 16, kickoffIso: '2026-12-20T18:00:00Z',
  });
  assert.equal(row.depth_rank, 2);
});
