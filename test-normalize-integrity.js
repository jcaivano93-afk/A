'use strict';

const assert = require('node:assert/strict');
const { normalizeStats, normalizeSnaps } = require('./normalize');

const rows = normalizeStats([
  {
    gsis_id: 'known-zero', passing_yards: 0, rushing_yards: 0,
    receiving_yards: 0, rushing_tds: 0, receiving_tds: 0,
    def_tackles_solo: 0, def_tackle_assists: 0,
    punt_return_yards: 0, kickoff_return_yards: 0,
    punt_returns: 0, kickoff_returns: 0,
    fumble_recovery_own: 0, fumble_recovery_opp: 0,
    sack_fumbles_lost: 0, rushing_fumbles_lost: 0, receiving_fumbles_lost: 0,
    fumbles_lost_total: 99, // not an nflverse player-stats dictionary field
  },
  {
    gsis_id: 'unknown-components',
    rushing_yards: 12,
    receiving_yards: null,
    rushing_tds: 1,
    // receiving_tds deliberately absent
    def_tackles_solo: 2,
    // assists deliberately absent
    punt_return_yards: 4,
    // kickoff return yards deliberately absent
    fumble_recovery_own: 1,
    // opponent recoveries deliberately absent
    sack_fumbles_lost: 0,
    rushing_fumbles_lost: 1,
    // receiving fumbles lost deliberately absent
  },
]);

const nested = normalizeStats([
  { gsis_id: 'nested-unknown', stats: { rushing_yards: 5, receiving_yards: '' } },
  { gsis_id: 'nested-zero', stats: { rushing_yards: '0', receiving_yards: 0 } },
]);
assert.equal(nested[0].stats.receiving_yards, null, 'empty nested source values must remain unknown');
assert.equal(nested[0].stats.rush_rec_yards, undefined, 'derived totals must not treat empty nested values as zero');
assert.equal(nested[1].stats.rush_rec_yards, 0, 'explicit numeric zero nested values must remain zero');

const known = rows[0].stats;
assert.equal(known.anytime_td, 0);
assert.equal(known.rush_rec_yards, 0);
assert.equal(known.tackles_combined, 0);
assert.equal(known.return_yards, 0);
assert.equal(known.return_attempts, 0);
assert.equal(known.fumble_recoveries, 0);
assert.equal(known.fumbles_lost, 0);

const unknown = rows[1].stats;
assert.equal(unknown.anytime_td, undefined, 'partial TD components must not create a total');
assert.equal(unknown.rush_rec_yards, undefined, 'missing receiving yards must not be treated as zero');
assert.equal(unknown.tackles_combined, undefined, 'missing tackle assists must not be treated as zero');
assert.equal(unknown.return_yards, undefined, 'missing kickoff return yards must not be treated as zero');
assert.equal(unknown.return_attempts, undefined, 'missing kickoff return attempts must not be treated as zero');
assert.equal(unknown.fumble_recoveries, undefined, 'missing opponent recoveries must not be treated as zero');
assert.equal(unknown.fumbles_lost, undefined, 'partial fumble-loss components must not create a total');
assert.equal(unknown.defensive_interceptions, undefined, 'missing defensive interceptions must remain unknown');

const snaps = normalizeSnaps([
  { gsis_id: 'snap-known', position: 'WR', offense_pct: 0 },
  { gsis_id: 'snap-unknown' },
  { gsis_id: 'defender', position: 'DE', offense_pct: 0.1, defense_pct: 0.75 },
  { gsis_id: 'kicker', position: 'K', offense_pct: 0, st_pct: 0.4 },
]);
assert.equal(snaps[0].snap_share, 0, 'explicit zero snap share must remain zero');
assert.equal(snaps[1].snap_share, null, 'missing snap share must remain unknown');
assert.equal(snaps[2].snap_share, 0.75, 'defenders must use defensive snap share, not offensive share');
assert.equal(snaps[3].snap_share, 0.4, 'kickers must use special-teams snap share');

console.log('PASS normalization missing-vs-zero tests');
