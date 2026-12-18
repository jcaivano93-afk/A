'use strict';
const assert = require('node:assert/strict');
process.env.VERCEL = '1';
const A = require('./automation');
const crypto = require('node:crypto');

const gameId = 'freeze-monitor-' + crypto.randomUUID();
const kickoffIso = '2026-12-20T18:00:00.000Z';
const baseline = A.getLastRuns().missedCount;
const first = A.recordFreezeScan({ checkedAt: '2026-12-20T16:30:00.000Z',
  games: [{ game_id: gameId, kickoff_iso: kickoffIso }],
  attempts: [{ gameId, ok: false, error: 'simulated pregame refresh failure' }] });
assert.equal(first.missedCount, baseline, 'an upcoming game is monitored but not prematurely counted as missed');
assert.equal(A.getLastRuns().freezeMonitoringEnabled, true);
assert.equal(A.getLastRuns().monitoredGameCount >= 1, true);

const after = A.recordFreezeScan({ checkedAt: '2026-12-20T18:01:00.000Z',
  games: [{ game_id: gameId, kickoff_iso: kickoffIso }] });
assert.equal(after.missedCount, baseline + 1, 'a monitored game without a freeze is recorded missed after kickoff');

const lateGameId = 'freeze-monitor-late-' + crypto.randomUUID();
const late = A.recordFreezeScan({ checkedAt: '2026-12-20T18:01:00.000Z',
  games: [{ game_id: lateGameId, kickoff_iso: '2026-12-20T17:00:00.000Z' }] });
assert.equal(late.missedCount, baseline + 1,
  'a game first observed after kickoff is not retroactively counted as a missed window');
assert.equal(A.getLastRuns().lastFreezeScanAt, '2026-12-20T18:01:00.000Z');
console.log('PASS pregame freeze monitoring records missed windows without retroactive false positives');
