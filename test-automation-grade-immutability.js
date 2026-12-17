'use strict';
const assert = require('node:assert/strict');
process.env.VERCEL = '1';
const A = require('./automation');

(async () => {
  const gameId = 'test-immutable-grade-2026';
  const pick = { week: 15, player: { gsis_id: 'player-1' }, prop: 'receiving_yards',
    usualNumber: 50, recommendedSide: 'over', chance: 0.7, chanceUnder: 0.3 };
  A.freeze(gameId, pick, 'pre-kickoff', { contextPolicy: 'target-specific-v2',
    pregameCutoff: { targetGameId: gameId, sourceAsOfKickoff: true } });
  const before = A.frozenPick(gameId);
  const scoreboard = { events: [{
    week: { number: 15 }, date: '2026-12-20T18:00:00.000Z', nflverse_game_id: gameId,
    competitions: [{ status: { type: { state: 'post' } }, competitors: [
      { team: { abbreviation: 'TB' } }, { team: { abbreviation: 'NO' } },
    ] }],
  }] };
  await A.runDaily({
    fetchScoreboard: async () => scoreboard,
    refreshFiles: async () => ({}),
    scheduleByGame: { [gameId]: { game_id: gameId, home_team: 'TB', away_team: 'NO',
      gameday: '2026-12-20', week: 15 } },
    statsByGame: { [gameId]: [{ gsis_id: 'player-1', stats: { receiving_yards: 75 } }] },
    picksByGame: {},
    propTrust: {},
  });
  const after = A.frozenPick(gameId);
  assert.deepEqual(after, before, 'postgame grading must not mutate the immutable frozen prediction');
  assert.equal(Object.hasOwn(after, 'actual'), false);
  assert.equal(Object.hasOwn(after, 'gradedAt'), false);
  assert.deepEqual(A.gradeForGame(gameId), {
    gradedAt: A.gradeForGame(gameId).gradedAt, actual: 75, hit: true, missLabel: null, push: false,
  });
  console.log('PASS frozen pregame prediction remains immutable after separate postgame grading');
})().catch(error => { console.error(error); process.exitCode = 1; });
