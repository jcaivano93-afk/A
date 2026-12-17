'use strict';
const assert = require('node:assert/strict');
process.env.VERCEL = '1';
const A = require('./automation');

(async () => {
  const gameId = 'test-refresh-fail-closed-2026';
  assert.equal(A.isFrozen(gameId), false);
  await assert.rejects(
    A.runPreKickoff({
      scheduleByGame: { [gameId]: { game_id: gameId, week: 15, kickoff_iso: futureKickoff } },
      refreshInjuryFiles: async () => ({}),
    }, gameId),
    /not completed and validated/
  );
  assert.equal(A.isFrozen(gameId), false, 'failed refresh must never freeze a pregame pick');

  const mismatchId = 'test-target-context-mismatch-2026';
  const futureKickoff = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const freshEvidence = { ok: true, validated: true, source: 'nflverse injuries',
    url: 'https://example.test/injuries.csv', fetchedAt: new Date().toISOString(), rows: 100,
    targetWeek: 15, rosterSource: 'nflverse weekly_rosters', rosterUrl: 'https://example.test/rosters.csv', rosterFetchedAt: new Date().toISOString(), rosterRows: 100, targetTeams: ['TB','NO'], teamCoverage: { TB: 50, NO: 50 } };
  await assert.rejects(
    A.runPreKickoff({
      scheduleByGame: { [mismatchId]: { game_id: mismatchId, week: 15, kickoff_iso: '2026-12-20T18:00:00.000Z' } },
      refreshInjuryFiles: async () => freshEvidence,
      contextForGame: async () => ({ study: { pregameCutoff: {
        targetGameId: 'some-other-game', targetKickoffIso: futureKickoff, eligibleGameIds: []
      } } }),
    }, mismatchId),
    /Target-specific study mismatch/
  );
  assert.equal(A.isFrozen(mismatchId), false, 'mismatched target context must never freeze a pick');

  console.log('PASS pregame automation refuses invalid refreshes and mismatched target contexts');
})().catch(error => { console.error(error); process.exitCode = 1; });
