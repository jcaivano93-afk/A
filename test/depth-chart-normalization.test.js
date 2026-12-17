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


test('slot-level depth-chart positions normalize to weekly roster position groups', () => {
  const { normalizePosition } = require('../prop-catalog');
  const pairs = [
    ['OL', 'LG'], ['OL', 'C'], ['OL', 'RG'], ['OL', 'RT'],
    ['DL', 'LDE'], ['DL', 'RDT'], ['LB', 'WLB'], ['LB', 'SLB'], ['LB', 'RILB'], ['LB', 'LILB'],
    ['DB', 'CB'], ['DB', 'LCB'], ['DB', 'RCB'], ['K', 'PK'],
  ];
  for (const [rosterPosition, chartPosition] of pairs) {
    assert.equal(normalizePosition(chartPosition), rosterPosition,
      `${chartPosition} should map to weekly roster group ${rosterPosition}`);
  }
});

test('slot-level positions receive depth ranks without weakening player/team identity', () => {
  const { normalizeRosters } = require('../normalize');
  const rows = normalizeRosters({
    rosters: [
      { gsis_id: 'ol-1', position: 'OL', team: 'AAA', week: 16 },
      { gsis_id: 'lb-1', position: 'LB', team: 'AAA', week: 16 },
      { gsis_id: 'k-1', position: 'K', team: 'AAA', week: 16 },
    ],
    depthCharts: [
      { gsis_id: 'ol-1', pos_abb: 'LG', pos_rank: 2, team: 'AAA', dt: '2026-12-18T12:00:00Z' },
      { gsis_id: 'lb-1', pos_abb: 'WLB', pos_rank: 1, team: 'AAA', dt: '2026-12-18T12:00:00Z' },
      { gsis_id: 'k-1', pos_abb: 'PK', pos_rank: 1, team: 'AAA', dt: '2026-12-18T12:00:00Z' },
      { gsis_id: 'ol-1', pos_abb: 'LG', pos_rank: 1, team: 'BBB', dt: '2026-12-18T12:00:00Z' },
    ],
    week: 16, kickoffIso: '2026-12-20T18:00:00Z',
  });
  assert.deepEqual(rows.map(row => row.depth_rank), [2, 1, 1],
    'rank joins must normalize slot labels but still require the same player ID and team');
});
