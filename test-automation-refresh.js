'use strict';
const assert = require('node:assert/strict');
process.env.VERCEL = '1';
const A = require('./automation');
const futureKickoff = new Date(Date.now() + 30 * 60 * 1000).toISOString();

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

  let earlyRefreshCalled = false;
  const earlyId = 'test-refresh-too-early-2026';
  await assert.rejects(A.runPreKickoff({
    scheduleByGame: { [earlyId]: { game_id: earlyId, week: 15, kickoff_iso: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() } },
    refreshInjuryFiles: async () => { earlyRefreshCalled = true; return {}; },
  }, earlyId), /only allowed inside the one-hour kickoff window/);
  assert.equal(earlyRefreshCalled, false);
  assert.equal(A.isFrozen(earlyId), false);

  let lateRefreshCalled = false;
  const lateId = 'test-refresh-after-kickoff-2026';
  await assert.rejects(A.runPreKickoff({
    scheduleByGame: { [lateId]: { game_id: lateId, week: 15, kickoff_iso: new Date(Date.now() - 1000).toISOString() } },
    refreshInjuryFiles: async () => { lateRefreshCalled = true; return {}; },
  }, lateId), /already started/);
  assert.equal(lateRefreshCalled, false);
  assert.equal(A.isFrozen(lateId), false);

  const mismatchId = 'test-target-context-mismatch-2026';
  const freshEvidence = { ok: true, validated: true, source: 'NFL.com official injury report',
    url: 'https://www.nfl.com/news/injury-report',
    sourceTimestamp: new Date(Date.now() - 60_000).toISOString(),
    fetchedAt: new Date().toISOString(), contentFetched: true,
    sourceContentSha256: 'a'.repeat(64), rows: 100,
    targetWeek: 15, rosterSource: 'NFL.com official weekly roster',
    rosterUrl: 'https://www.nfl.com/teams/tampa-bay-buccaneers/roster',
    rosterSourceTimestamp: new Date(Date.now() - 120_000).toISOString(),
    rosterFetchedAt: new Date().toISOString(), rosterContentFetched: true,
    rosterContentSha256: 'b'.repeat(64), rosterRows: 100,
    rosterFallbackReason: 'ESPN target-week roster source unavailable',
    rosterUnavailablePrimarySourceId: 'espn',
    targetTeams: ['TB','NO'], teamCoverage: { TB: 50, NO: 50 } };
  await assert.rejects(
    A.runPreKickoff({
      scheduleByGame: { [mismatchId]: { game_id: mismatchId, week: 15, kickoff_iso: futureKickoff } },
      refreshInjuryFiles: async () => freshEvidence,
      contextForGame: async () => ({ study: { pregameCutoff: {
        targetGameId: 'some-other-game', targetKickoffIso: futureKickoff, eligibleGameIds: []
      } } }),
    }, mismatchId),
    /Target-specific study mismatch/
  );
  assert.equal(A.isFrozen(mismatchId), false, 'mismatched target context must never freeze a pick');

  const successId = 'test-pregame-freeze-success-2026';
  const successKickoff = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const successEvidence = { ...freshEvidence, fetchedAt: new Date().toISOString(),
    rosterFetchedAt: new Date().toISOString(), targetWeek: 15 };
  const successRun = await A.runPreKickoff({
    scheduleByGame: { [successId]: { game_id: successId, week: 15, kickoff_iso: successKickoff, home_team: 'TB', away_team: 'NO' } },
    rowsByGame: { [successId]: [] },
    // A deliberately wrong global study proves the target-specific provider wins.
    study: { pregameCutoff: { targetGameId: 'wrong-global-context' } },
    requireEvidenceArchive: true,
    archivePregameEvidence: async () => ({    schemaVersion: 1, gameId: String(successId), targetKickoffIso: successKickoff,
    sourceManifestSha256: 'a'.repeat(64), sha256: 'b'.repeat(64), bytes: 123,
    sourceArchive: { sha256: 'c'.repeat(64), bytes: 456, pathname: `gridiron-edge/pregame-source/${'c'.repeat(64)}.tar.gz`, sourceManifestSha256: 'a'.repeat(64) },
    pathname: `gridiron-edge/pregame-evidence/${encodeURIComponent(successId)}/${'b'.repeat(64)}.json.gz`,
    contentType: 'application/gzip', archivedAt: new Date().toISOString()}),
    refreshInjuryFiles: async () => successEvidence,
    contextForGame: async () => ({ study: { pregameCutoff: {
      targetGameId: successId, targetKickoffIso: successKickoff,
      eligibleGameIds: [], sourceAsOfKickoff: true,
    } }, snapsByGame: {}, tdContext: null }),
    rosterHistory: [], injuriesRows: [], rosterRows: [], propTrust: {}, playersByGsis: {},
  }, successId);
  assert.equal(successRun.ok, true);
  assert.equal(A.isFrozen(successId), true, 'valid pregame evidence and exact target context must create a durable frozen entry');
  assert.equal(A.frozenEntry(successId).reason, 'pre-kickoff');
  assert.equal(A.frozenEntry(successId).pick, null, 'a no-candidate game is frozen explicitly without inventing a pick');
  assert.equal(A.frozenEntry(successId).evidenceArchive.sha256, 'b'.repeat(64), 'the immutable evidence reference is stored with the frozen entry');

  const missingArchiveId = 'test-required-evidence-archive-2026';
  const missingArchiveKickoff = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  await assert.rejects(A.runPreKickoff({
    scheduleByGame: { [missingArchiveId]: { game_id: missingArchiveId, week: 15, kickoff_iso: missingArchiveKickoff, home_team: 'TB', away_team: 'NO' } },
    rowsByGame: { [missingArchiveId]: [] }, requireEvidenceArchive: true,
    refreshInjuryFiles: async () => ({ ...freshEvidence, fetchedAt: new Date().toISOString(), rosterFetchedAt: new Date().toISOString() }),
    contextForGame: async () => ({ study: { pregameCutoff: { targetGameId: missingArchiveId,
      targetKickoffIso: missingArchiveKickoff, eligibleGameIds: [], sourceAsOfKickoff: true } } }),
  }, missingArchiveId), /evidence archiver is unavailable/);
  assert.equal(A.isFrozen(missingArchiveId), false, 'production freeze mode must fail closed without an evidence archiver');

  console.log('PASS pregame automation refuses invalid refreshes, rejects mismatched contexts, and freezes valid target games only with required evidence archival');
})().catch(error => { console.error(error); process.exitCode = 1; });
