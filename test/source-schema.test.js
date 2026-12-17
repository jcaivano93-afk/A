'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSchema, REQUIRED_FIELDS, compact } = require('../fetch-data');

test('source schema validation accepts required nflverse columns', () => {
  for (const [name, fields] of Object.entries(REQUIRED_FIELDS)) {
    const row = Object.fromEntries(fields.map(field => [field, 0]));
    assert.doesNotThrow(() => validateSchema(name, [row]), name);
  }
});

test('source schema validation fails fast with named missing columns', () => {
  assert.throws(
    () => validateSchema('pbp', [{ game_id: 'g1', week: 1 }]),
    /pbp source schema is missing required columns:/
  );
});

test('injury schema requires status fields but permits the absent 2025+ date_modified column', () => {
  assert.doesNotThrow(() => validateSchema('injuries', [{
    season: 2026, week: 1, team: 'AAA', gsis_id: 'p1', report_status: 'Out', practice_status: 'DNP'
  }]));
  assert.throws(() => validateSchema('injuries', [{
    season: 2026, week: 1, team: 'AAA', gsis_id: 'p1', practice_status: 'DNP'
  }]), /injuries source schema is missing required columns: report_status/);
  assert.throws(() => validateSchema('weekly_rosters', [{ season: 2026, week: 1, team: 'AAA', gsis_id: 'p1' }]),
    /weekly_rosters source schema is missing required columns: status/);
});

test('source schema validation requires the PFR-to-GSIS crosswalk fields', () => {
  assert.throws(() => validateSchema('players', [{ gsis_id: '00-0000001' }]), /players source schema is missing required columns: pfr_id/);
  assert.throws(() => validateSchema('snap_counts', [{ game_id: 'g1', week: 1 }]), /snap_counts source schema is missing required columns:/);
});

test('PBP compaction retains fields required for longest reception derivation', () => {
  const row = {
    season: 2026, season_type: 'REG', game_id: 'g1', week: 1, play_id: 10,
    posteam: 'AAA', defteam: 'BBB', play_type: 'pass', receiver_player_id: 'gsis-1',
    complete_pass: 1, yards_gained: 42, receiving_yards: 21,
  };
  const [kept] = compact('pbp', [row]);
  assert.equal(kept.receiver_player_id, 'gsis-1');
  assert.equal(kept.complete_pass, 1);
  assert.equal(kept.yards_gained, 42);
  assert.equal(kept.receiving_yards, 21);
});
