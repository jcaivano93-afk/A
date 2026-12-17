'use strict';

const assert = require('node:assert/strict');
const { auditPlayer } = require('./player-audit');

const audit = auditPlayer({
  player: { gsis_id: 'defender', full_name: 'Test Defender', position: 'DE', team: 'AAA' },
  studyPlayer: { position: 'DL', fullGames: [] },
  snapsByGame: {
    g1: [{ gsis_id: 'defender', week: 1, position: 'DL', defense_snaps: 24 }],
  },
  rosterHistory: [],
  injuriesRows: [],
  rosterRows: [],
  scheduleByGame: {},
  week: 1,
});

assert.equal(audit.recentSnapShare, null,
  'missing defensive snap percentage must not be averaged as zero');
assert.ok(audit.flags.some(flag => flag.code === 'current_week_snap_without_stats'),
  'defensive participation without a player-stat row must be flagged');
assert.equal(audit.status, 'needs_individual_verification');

console.log('PASS player-audit missing-vs-zero tests');
