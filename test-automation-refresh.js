'use strict';
const assert = require('node:assert/strict');
process.env.VERCEL = '1';
const A = require('./automation');

(async () => {
  const gameId = 'test-refresh-fail-closed-2026';
  assert.equal(A.isFrozen(gameId), false);
  await assert.rejects(
    A.runPreKickoff({
      scheduleByGame: { [gameId]: { game_id: gameId, week: 15, kickoff_iso: '2026-12-20T18:00:00.000Z' } },
      refreshInjuryFiles: async () => ({}),
    }, gameId),
    /not completed and validated/
  );
  assert.equal(A.isFrozen(gameId), false, 'failed refresh must never freeze a pregame pick');
  console.log('PASS pregame automation refuses to freeze when refresh evidence is absent');
})().catch(error => { console.error(error); process.exitCode = 1; });
