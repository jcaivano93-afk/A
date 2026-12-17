'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function buildPregameEvidence({
  gameId, game, targetContext, rosterRows = [], rosterHistory = [],
  injuriesRows = [], playersByGsis = {}, eligiblePlayers = [], audits = [],
  pick = null, matchupSnapshot = null, refreshEvidence = null,
  outputDir = '/tmp/gridiron-edge/pregame-evidence',
}) {
  const study = targetContext?.study;
  const cutoff = study?.pregameCutoff;
  if (!gameId || !game || !cutoff ||
      String(cutoff.targetGameId) !== String(gameId) ||
      Date.parse(cutoff.targetKickoffIso || '') !== Date.parse(game.kickoff_iso || '') ||
      cutoff.sourceAsOfKickoff !== true) {
    throw new Error('Cannot archive pregame evidence without an exact, verified target-game cutoff.');
  }
  if (!Array.isArray(cutoff.eligibleGameIds) ||
      !targetContext.scheduleByGame || !Array.isArray(targetContext.stats) ||
      !Array.isArray(targetContext.pbp) || !targetContext.snapsByGame) {
    throw new Error('Target-specific source inputs are incomplete; refusing to create an evidence archive.');
  }
  const rosterIds = new Set(rosterRows.map(row => String(row.gsis_id || '')).filter(Boolean));
  const relevantRosterHistory = rosterHistory.filter(row => rosterIds.has(String(row.gsis_id || '')));
  const relevantInjuries = injuriesRows.filter(row =>
    rosterIds.has(String(row.gsis_id || '')) &&
    Number(row.week) === Number(game.week) &&
    Number(row.season) === Number(cutoff.sourceManifest?.season));
  const relevantPlayers = Object.fromEntries(Object.entries(playersByGsis)
    .filter(([id]) => rosterIds.has(String(id))));
  const sourceManifest = cutoff.sourceManifest || null;
  if (!sourceManifest || sourceManifest.ok !== true) {
    throw new Error('Verified source manifest is missing from the target-specific study.');
  }
  const payload = {
    schemaVersion: 1,
    game: JSON.parse(JSON.stringify(game)),
    targetKickoffIso: game.kickoff_iso,
    capturedAt: new Date().toISOString(),
    modelVersion: cutoff.modelVersion || null,
    pregameCutoff: JSON.parse(JSON.stringify(cutoff)),
    sourceManifest: JSON.parse(JSON.stringify(sourceManifest)),
    inputs: {
      eligibleGameIds: cutoff.eligibleGameIds.slice(),
      scheduleByGame: JSON.parse(JSON.stringify(targetContext.scheduleByGame)),
      stats: JSON.parse(JSON.stringify(targetContext.stats)),
      pbp: JSON.parse(JSON.stringify(targetContext.pbp)),
      snapsByGame: JSON.parse(JSON.stringify(targetContext.snapsByGame)),
      playersPos: JSON.parse(JSON.stringify(targetContext.playersPos || {})),
      ftnByGame: JSON.parse(JSON.stringify(targetContext.ftnByGame || {})),
      tdContext: JSON.parse(JSON.stringify(targetContext.tdContext || null)),
      targetWeekRoster: JSON.parse(JSON.stringify(rosterRows)),
      relevantRosterHistory: JSON.parse(JSON.stringify(relevantRosterHistory)),
      targetWeekInjuries: JSON.parse(JSON.stringify(relevantInjuries)),
      playerIdentity: JSON.parse(JSON.stringify(relevantPlayers)),
    },
    decision: {
      refreshEvidence: JSON.parse(JSON.stringify(refreshEvidence)),
      eligiblePlayers: JSON.parse(JSON.stringify(eligiblePlayers)),
      playerAudits: JSON.parse(JSON.stringify(audits)),
      pick: JSON.parse(JSON.stringify(pick)),
      matchupSnapshot: JSON.parse(JSON.stringify(matchupSnapshot)),
    },
  };
  const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9 });
  const digest = sha256(compressed);
  const safeGameId = encodeURIComponent(String(gameId));
  const relative = path.join(safeGameId, digest + '.json.gz');
  const localPath = path.join(outputDir, relative);
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, compressed, { flag: 'wx' });
  const manifestDigest = sha256(Buffer.from(JSON.stringify(sourceManifest)));
  return {
    schemaVersion: 1,
    gameId: String(gameId),
    targetKickoffIso: game.kickoff_iso,
    sourceManifestSha256: manifestDigest,
    sha256: digest,
    bytes: compressed.length,
    pathname: 'gridiron-edge/pregame-evidence/' + safeGameId + '/' + digest + '.json.gz',
    contentType: 'application/gzip',
    archivedAt: payload.capturedAt,
  };
}

module.exports = { buildPregameEvidence, sha256 };
