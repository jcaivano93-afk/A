'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { buildPregameEvidence, sha256 } = require('../pregame-evidence');

test('pregame evidence archive is target-specific, content-addressed, and contains its source inputs', () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gridiron-evidence-'));
  try {
    const gameId = '2026_15_TB_NO';
    const kickoff = '2026-12-20T18:00:00.000Z';
    const sourceManifest = { ok: true, season: 2026, sources: {
      stats_player: { fetchedAt: '2026-12-20T15:00:00.000Z', rows: 20 },
      injuries: { fetchedAt: '2026-12-20T17:30:00.000Z', rows: 5 },
    } };
    const targetContext = {
      study: { pregameCutoff: { targetGameId: gameId, targetKickoffIso: kickoff,
        sourceAsOfKickoff: true, eligibleGameIds: ['prior-game'], sourceManifest, modelVersion: 'test-sha' } },
      scheduleByGame: { 'prior-game': { game_id: 'prior-game' } },
      stats: [{ game_id: 'prior-game', gsis_id: 'p1', stats: { receiving_yards: 50 } }],
      pbp: [{ game_id: 'prior-game', play_id: 1 }],
      snapsByGame: { 'prior-game': [{ gsis_id: 'p1', offense_snaps: 40 }] },
      playersPos: { p1: 'WR' },
      ftnByGame: { 'prior-game': [{ game_id: 'prior-game' }] },
      tdContext: null,
    };
    const ref = buildPregameEvidence({
      gameId, game: { game_id: gameId, week: 15, kickoff_iso: kickoff },
      targetContext, rosterRows: [{ gsis_id: 'p1', team: 'TB' }],
      rosterHistory: [{ gsis_id: 'p1', week: 14 }, { gsis_id: 'other', week: 14 }],
      injuriesRows: [{ gsis_id: 'p1', week: 15, season: 2026 }, { gsis_id: 'other', week: 15, season: 2026 }],
      playersByGsis: { p1: { gsis_id: 'p1', name: 'Player One' }, other: { gsis_id: 'other' } },
      eligiblePlayers: [{ gsis_id: 'p1' }], audits: [{ gsis_id: 'p1', status: 'available' }],
      pick: null, matchupSnapshot: null, refreshEvidence: { ok: true, fetchedAt: '2026-12-20T17:30:00.000Z' },
      outputDir,
    });
    assert.equal(ref.gameId, gameId);
    assert.equal(ref.targetKickoffIso, kickoff);
    assert.match(ref.pathname, new RegExp(ref.sha256));
    const file = path.join(outputDir, encodeURIComponent(gameId), ref.sha256 + '.json.gz');
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.length, ref.bytes);
    assert.equal(sha256(bytes), ref.sha256);
    const payload = JSON.parse(zlib.gunzipSync(bytes).toString('utf8'));
    assert.deepEqual(payload.pregameCutoff.eligibleGameIds, ['prior-game']);
    assert.equal(payload.inputs.stats[0].stats.receiving_yards, 50);
    assert.equal(payload.inputs.relevantRosterHistory.length, 1);
    assert.equal(payload.inputs.targetWeekInjuries.length, 1);
    assert.deepEqual(Object.keys(payload.inputs.playerIdentity), ['p1']);
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true });
  }
});

test('pregame evidence archive rejects an unverified or mismatched target cutoff', () => {
  assert.throws(() => buildPregameEvidence({
    gameId: 'target', game: { game_id: 'target', kickoff_iso: '2026-12-20T18:00:00Z' },
    targetContext: { study: { pregameCutoff: { targetGameId: 'other', targetKickoffIso: '2026-12-20T18:00:00Z', sourceAsOfKickoff: true } } },
  }), /exact, verified target-game cutoff/);
});
