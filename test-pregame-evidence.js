'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { buildPregameEvidence, sha256 } = require('./pregame-evidence');

const game = { game_id: 'test-game', week: 15, kickoff_iso: '2026-12-20T18:00:00.000Z' };
const sourceManifest = { season: 2026, finishedAt: '2026-12-20T15:01:00.000Z', ok: true, sources: {
  stats_player: { fetchedAt: '2026-12-20T15:00:00.000Z', rows: 1, bytes: 100, url: 'https://example.test/stats.csv',
    dataPeriod: { season: 2026, weeks: [1, 2] }, contentSha256: 'b'.repeat(64),
    upstreamAvailableAt: '2026-12-20T14:59:00.000Z',
    upstreamEvidence: { status: 'verified', digestMatches: true }, resolvedUrl: 'https://example.test/stats.csv' }
} };
const manifestHash = sha256(Buffer.from(JSON.stringify(sourceManifest)));

const { normalizeSourceManifest } = require('./pregame-evidence');
assert.deepEqual(normalizeSourceManifest({ ...sourceManifest, startedAt: 'ignored', failures: [] }), sourceManifest);

const sourceHash = 'a'.repeat(64);
const sourceArchiveRef = { sha256: sourceHash, bytes: 123,
  pathname: `gridiron-edge/pregame-source/${sourceHash}.tar.gz`,
  sourceManifestSha256: manifestHash };
const study = { players: { p1: { position: 'WR', tendencies: { receiving_yards: { last5: [10, 20, 30, 40, 50] } } } },
  pregameCutoff: { targetGameId: game.game_id, targetKickoffIso: game.kickoff_iso,
    sourceAsOfKickoff: true, eligibleGameIds: [], sourceManifest } };
study.players.p1._study = study;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ge-pregame-evidence-'));
const archive = buildPregameEvidence({
  gameId: game.game_id, game,
  targetContext: { study, scheduleByGame: {}, stats: [], pbp: [], snapsByGame: {} },
  targetStudy: study, sourceArchiveRef, rosterRows: [{ gsis_id: 'p1' }],
  outputDir: dir,
});
const file = path.join(dir, encodeURIComponent(game.game_id), archive.sha256 + '.json.gz');
const payload = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
assert.deepEqual(payload.decision.targetStudy.players.p1.tendencies.receiving_yards.last5, [10,20,30,40,50]);
assert.equal(Object.hasOwn(payload.decision.targetStudy.players.p1, '_study'), false);
assert.equal(payload.decision.targetStudy.pregameCutoff.targetGameId, game.game_id);
fs.rmSync(dir, { recursive: true, force: true });
console.log('PASS pregame evidence archive safely serializes cyclic study player references');
