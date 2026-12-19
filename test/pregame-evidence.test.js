'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { buildPregameEvidence, buildSourceArchiveReference, normalizeSourceManifest, sha256 } = require('../pregame-evidence');

test('pregame evidence archive is target-specific, content-addressed, and contains its source inputs', () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gridiron-evidence-'));
  try {
    const gameId = '2026_15_TB_NO';
    const kickoff = '2026-12-20T18:00:00.000Z';
    const sourceDefinitions = {
      stats_player: { sourceId: 'espn', category: 'player_stats', url: 'https://www.espn.com/nfl/stats/player' },
      pbp: { sourceId: 'nfl_official', category: 'play_by_play', url: 'https://www.nfl.com/stats/player-stats/passing' },
      snap_counts: { sourceId: 'nfl_official', category: 'player_stats', url: 'https://www.nfl.com/stats/player-stats/snap-counts' },
      schedules: { sourceId: 'nfl_official', category: 'schedule', url: 'https://www.nfl.com/schedules' },
      weekly_rosters: { sourceId: 'nfl_official', category: 'player_identity', url: 'https://www.nfl.com/teams/tampa-bay-buccaneers/roster' },
      depth_charts: { sourceId: 'nfl_official', category: 'player_identity', url: 'https://www.nfl.com/teams/tampa-bay-buccaneers/depth-chart' },
      injuries: { sourceId: 'nfl_official', category: 'availability', url: 'https://www.nfl.com/injuries' },
      players: { sourceId: 'espn', category: 'player_identity', url: 'https://www.espn.com/nfl/players' },
    };
    const sourceManifest = normalizeSourceManifest({ ok: true, season: 2026, sources: {
      ...Object.fromEntries(Object.entries(sourceDefinitions).map(([name, source]) => [name, {
        ...source,
        sourceTimestamp: name === 'injuries' ? '2026-12-20T17:15:00.000Z' : '2026-12-20T15:00:00.000Z',
        fetchedAt: name === 'injuries' ? '2026-12-20T17:30:00.000Z' : '2026-12-20T15:00:00.000Z',
        contentFetched: true,
        contentSha256: 'a'.repeat(64), rows: 20,
      }])),
      ftn_charting: {
        sourceId: 'nflverse', category: 'defense_allowance',
        url: 'https://github.com/nflverse/nflverse-data/releases/download/ftn_charting/ftn_charting_2026.csv',
        fetchedAt: '2026-12-20T15:00:00.000Z', rows: 5,
      },
    } }, { kickoffIso: kickoff });
    const sourceArchiveRef = { schemaVersion: 1, sha256: 'c'.repeat(64), bytes: 1234,
      pathname: `gridiron-edge/pregame-source/${'c'.repeat(64)}.tar.gz`, contentType: 'application/gzip',
      sourceManifestSha256: sha256(Buffer.from(JSON.stringify(sourceManifest))) };
    const targetContext = {
      study: { pregameCutoff: { targetGameId: gameId, targetKickoffIso: kickoff,
        sourceAsOfKickoff: true, eligibleGameIds: ['prior-game'], sourceManifest, modelVersion: 'test-sha' } },
      scheduleByGame: { 'prior-game': { game_id: 'prior-game' } },
      stats: [{ game_id: 'prior-game', gsis_id: 'p1', stats: { receiving_yards: 50 } }],
      pbp: [{ game_id: 'prior-game', play_id: 1 }],
      snapsByGame: { 'prior-game': [{ gsis_id: 'p1', offense_snaps: 40 }] },
      playersPos: { p1: 'WR' },
      ftnByGame: {},
      tdContext: null,
    };
    const ref = buildPregameEvidence({
      gameId, game: { game_id: gameId, week: 15, kickoff_iso: kickoff },
      targetContext, targetStudy: targetContext.study, sourceArchiveRef, rosterRows: [{ gsis_id: 'p1', team: 'TB' }],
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
    assert.equal(payload.sourceArchive.sha256, sourceArchiveRef.sha256);
    assert.equal(payload.sourceManifest.sources.injuries.pregameEligible, true,
      'the immutable archive must retain eligibility evaluated against the target kickoff');
    assert.equal(payload.sourceManifest.sources.injuries.sourceTimingStatus, 'pre_kickoff');
    assert.deepEqual(payload.decision.targetStudy.pregameCutoff.eligibleGameIds, ['prior-game']);
    assert.equal(Object.hasOwn(payload.inputs, 'stats'), false, 'large shared source datasets are referenced, not duplicated per game');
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

test('pregame evidence archive cannot trust a caller-supplied cutoff boolean for nflverse feeds', () => {
  const names = ['stats_player', 'pbp', 'snap_counts', 'schedules', 'weekly_rosters',
    'depth_charts', 'injuries', 'players'];
  const sourceManifest = {
    ok: true,
    sources: Object.fromEntries(names.map(name => [name, {
      url: 'https://github.com/nflverse/nflverse-data/releases/download/' + name + '/data.csv.gz',
      fetchedAt: '2026-12-20T15:00:00.000Z',
      rows: 10,
    }])),
  };
  assert.throws(() => buildPregameEvidence({
    gameId: 'target', game: { game_id: 'target', week: 15, kickoff_iso: '2026-12-20T18:00:00Z' },
    targetContext: {
      study: { pregameCutoff: {
        targetGameId: 'target', targetKickoffIso: '2026-12-20T18:00:00Z',
        sourceAsOfKickoff: true, sourceManifest,
      } },
      scheduleByGame: {}, stats: [], pbp: [], snapsByGame: {},
    },
    targetStudy: { pregameCutoff: {
      targetGameId: 'target', targetKickoffIso: '2026-12-20T18:00:00Z',
      sourceAsOfKickoff: true, sourceManifest,
    } },
  }), /exact, verified target-game cutoff/);
});

test('shared source archive reference hashes deterministic source bytes and manifest', async () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gridiron-source-'));
  try {
    const file = path.join(outputDir, 'source.tar.gz');
    const bytes = Buffer.from('deterministic source archive bytes');
    fs.writeFileSync(file, bytes);
    const kickoffIso = '2026-12-20T18:00:00.000Z';
    const sourceManifest = normalizeSourceManifest({ ok: true, season: 2026, sources: { players: {
      sourceId: 'espn', category: 'player_identity', url: 'https://www.espn.com/nfl/players',
      sourceTimestamp: '2026-12-20T15:00:00.000Z', retrievedAt: '2026-12-20T15:05:00.000Z',
      contentFetched: true, contentSha256: 'a'.repeat(64), rows: 1,
    } } }, { kickoffIso });
    const ref = await buildSourceArchiveReference({ file, sourceManifest, kickoffIso });
    assert.equal(ref.sha256, sha256(bytes));
    assert.equal(ref.bytes, bytes.length);
    assert.equal(ref.pathname, `gridiron-edge/pregame-source/${ref.sha256}.tar.gz`);
    assert.equal(ref.sourceManifestSha256, sha256(Buffer.from(JSON.stringify(sourceManifest))));
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true });
  }
});
