'use strict';
const assert = require('node:assert/strict');
process.env.VERCEL = '1';
const A = require('./automation');

(async () => {
  const gameId = 'test-final-availability-after-freeze-2026';
  const kickoffIso = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  const originalPick = { week: 15, player: { gsis_id: 'player-final-1' },
    prop: 'receiving_yards', usualNumber: 50, recommendedSide: 'over', chance: 0.7 };
  A.freeze(gameId, originalPick, 'pre-kickoff', { contextPolicy: 'target-specific-v2' });
  const frozenBefore = A.frozenEntry(gameId);
  let adjudications = 0;
  const result = await A.runPreKickoff({
    scheduleByGame: { [gameId]: { game_id: gameId, week: 15, kickoff_iso: kickoffIso,
      home_team: 'TB', away_team: 'NO' } },
    adjudicateFinalAvailability: async ({ game, gameId: targetId }) => {
      adjudications++;
      assert.equal(targetId, gameId);
      assert.equal(game.kickoff_iso, kickoffIso);
      return {
        checkedAt: new Date().toISOString(),
        sourceRefresh: { ok: true, validated: true, fetchedAt: new Date().toISOString() },
        players: [{ gsisId: 'player-final-1', status: 'questionable', eligible: false,
          reason: 'unresolved_questionable' }],
      };
    },
  }, gameId);

  assert.equal(adjudications, 1,
    'a previously frozen game inside the final 30-minute window must receive final availability adjudication');
  assert.equal(result.type, 'final-availability');
  assert.equal(result.ok, true);
  assert.equal(A.isFrozen(gameId), true);
  assert.deepEqual(A.frozenEntry(gameId), frozenBefore,
    'final availability adjudication must never mutate the original frozen prediction or evidence');
  const finalRecord = A.finalAvailabilityForGame(gameId);
  assert.equal(finalRecord.status, 'completed');
  assert.equal(finalRecord.players[0].status, 'questionable');
  assert.equal(finalRecord.players[0].eligible, false);
  assert.equal(finalRecord.players[0].reason, 'unresolved_questionable');

  const repeat = await A.runPreKickoff({
    scheduleByGame: { [gameId]: { game_id: gameId, week: 15, kickoff_iso: kickoffIso,
      home_team: 'TB', away_team: 'NO' } },
    adjudicateFinalAvailability: async () => { adjudications++; throw new Error('must not repeat a completed final adjudication'); },
  }, gameId);
  assert.equal(repeat.summary, 'final availability already recorded');
  assert.equal(adjudications, 1, 'completed final adjudication must be idempotent');
  console.log('PASS final availability is recorded separately after freeze without mutating frozen evidence');
})().catch(error => { console.error(error); process.exitCode = 1; });
