'use strict';
const assert = require('node:assert/strict');
process.env.VERCEL = '1';
const A = require('./automation');

function validSourceRefresh(kickoffIso) {
  const fetchedAt = new Date().toISOString();
  const sourceTimestamp = new Date(Date.parse(fetchedAt) - 30000).toISOString();
  const teamSource = (team, teamId) => ({
    source: 'ESPN NFL team roster API', team, teamId,
    url: `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${teamId}/roster?limit=500`,
    sourceTimestamp, fetchedAt, season: 2026, rosterCount: 60, activeRosterCount: 50,
    sha256: 'a'.repeat(64), bytes: 120000,
  });
  return { ok: true, validated: true, fetchedAt,
    independentRoster: { ok: true, validated: true, source: 'ESPN NFL team roster API',
      teamsUrl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams',
      directoryFetchedAt: fetchedAt, directorySha256: 'b'.repeat(64), directoryBytes: 12000,
      season: 2026, teamCount: 32, targetTeams: ['TB','NO'],
      teamSources: [teamSource('TB','27'), teamSource('NO','18')],
      rosterCount: 120, freshnessWindowMinutes: 90,
      independentIdentity: { status: 'unresolved', eligible: false, reason: 'test_identity_not_supplied' } },
  };
}

(async () => {
  const gameId = 'test-final-availability-after-freeze-2026';
  const kickoffIso = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  const originalPick = { week: 15, player: { gsis_id: 'player-final-1' },
    prop: 'receiving_yards', usualNumber: 50, recommendedSide: 'over', chance: 0.7 };
  A.freeze(gameId, originalPick, 'pre-kickoff', { contextPolicy: 'target-specific-v2' });
  const frozenBefore = A.frozenEntry(gameId);
  let adjudications = 0;
  const result = await A.runPreKickoff({
    scheduleByGame: { [gameId]: { game_id: gameId, week: 15, season: 2026, kickoff_iso: kickoffIso,
      home_team: 'TB', away_team: 'NO' } },
    adjudicateFinalAvailability: async ({ game, gameId: targetId }) => {
      adjudications++;
      assert.equal(targetId, gameId);
      assert.equal(game.kickoff_iso, kickoffIso);
      return {
        checkedAt: new Date().toISOString(),
        sourceRefresh: validSourceRefresh(kickoffIso),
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
  const notDueId = 'test-final-availability-not-due-2026';
  const notDueKickoff = new Date(Date.now() + 40 * 60 * 1000).toISOString();
  A.freeze(notDueId, originalPick, 'pre-kickoff');
  const notDue = await A.runPreKickoff({ scheduleByGame: { [notDueId]: {
    game_id: notDueId, week: 15, kickoff_iso: notDueKickoff, home_team: 'TB', away_team: 'NO'
  } } }, notDueId);
  assert.equal(notDue.summary, 'final availability not due yet');
  assert.equal(A.finalAvailabilityForGame(notDueId), null,
    'a game outside the final 30-minute window must not be adjudicated or recorded');

  const invalidId = 'test-final-availability-invalid-source-2026';
  const invalidKickoff = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  A.freeze(invalidId, originalPick, 'pre-kickoff');
  await assert.rejects(A.runPreKickoff({
    scheduleByGame: { [invalidId]: { game_id: invalidId, week: 15, kickoff_iso: invalidKickoff,
      home_team: 'TB', away_team: 'NO' } },
    adjudicateFinalAvailability: async () => ({ checkedAt: new Date().toISOString(),
      sourceRefresh: { ok: true, validated: true }, players: [] }),
  }, invalidId), /lacks a fresh, validated pre-kickoff source refresh/);
  assert.equal(A.finalAvailabilityForGame(invalidId), null,
    'invalid or stale source refresh must never create a completed final availability record');

  const retryId = 'test-final-availability-retry-2026';
  const retryKickoff = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  A.freeze(retryId, originalPick, 'pre-kickoff');
  let retryCalls = 0;
  const retryContext = {
    scheduleByGame: { [retryId]: { game_id: retryId, week: 15, season: 2026, kickoff_iso: retryKickoff,
      home_team: 'TB', away_team: 'NO' } },
    adjudicateFinalAvailability: async () => {
      retryCalls++;
      if (retryCalls === 1) return { checkedAt: new Date().toISOString(),
        sourceRefresh: { ok: true, validated: false }, players: [] };
      return { checkedAt: new Date().toISOString(),
        sourceRefresh: validSourceRefresh(retryKickoff),
        players: [{ gsisId: 'player-final-1', status: 'out', eligible: false, reason: 'confirmed_out' }] };
    },
  };
  await assert.rejects(A.runPreKickoff(retryContext, retryId),
    /lacks a fresh, validated pre-kickoff source refresh/);
  assert.equal(A.finalAvailabilityForGame(retryId), null,
    'a failed adjudication must not be recorded as completed');
  const retried = await A.runPreKickoff(retryContext, retryId);
  assert.equal(retried.ok, true);
  assert.equal(retryCalls, 2, 'a failed adjudication must remain retryable on the next scheduled poll');
  assert.equal(A.finalAvailabilityForGame(retryId).players[0].status, 'out');

  console.log('PASS final availability is recorded separately after freeze without mutating frozen evidence');
})().catch(error => { console.error(error); process.exitCode = 1; });
