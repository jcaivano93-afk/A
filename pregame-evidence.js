'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const SourceRegistry = require('./source-registry');
const G = require('./gaps');

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function evidenceClone(value, label) {
  // Study players carry an internal back-reference to the parent study via
  // _study. It is useful at runtime but creates a cycle in immutable evidence.
  // Omit only that implementation detail; retain all player/stat evidence.
  try {
    return JSON.parse(JSON.stringify(value, (key, item) =>
      key === '_study' ? undefined : item));
  } catch (error) {
    throw new Error(`Cannot serialize ${label} for immutable pregame evidence: ${error.message}`);
  }
}

function normalizeSourceManifest(manifest, options = {}) {
  return SourceRegistry.normalizeSourceManifest(manifest, options);
}
async function buildSourceArchiveReference({ file, sourceManifest, kickoffIso }) {
  if (!file || !sourceManifest || sourceManifest.ok !== true || !fs.existsSync(file) ||
      !Number.isFinite(SourceRegistry.parseIsoTimestamp(kickoffIso))) {
    throw new Error('A validated immutable source-data archive and exact target kickoff are required before freezing.');
  }
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  for await (const chunk of fs.createReadStream(file)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  const digest = hash.digest('hex');
  return {
    schemaVersion: 1,
    sha256: digest,
    bytes,
    pathname: `gridiron-edge/pregame-source/${digest}.tar.gz`,
    contentType: 'application/gzip',
    sourceManifestSha256: sha256(Buffer.from(JSON.stringify(
      normalizeSourceManifest(sourceManifest, { kickoffIso })))),
  };
}

function buildPregameEvidence({
  gameId, game, targetContext, targetStudy, sourceArchiveRef,
  rosterRows = [], rosterHistory = [], injuriesRows = [], playersByGsis = {},
  eligiblePlayers = [], audits = [], pick = null, matchupSnapshot = null,
  refreshEvidence = null, outputDir = '/tmp/gridiron-edge/pregame-evidence',
}) {
  const study = targetStudy || targetContext?.study;
  const cutoff = study?.pregameCutoff;
  if (!gameId || !game || !cutoff ||
      String(cutoff.targetGameId) !== String(gameId) ||
      Date.parse(cutoff.targetKickoffIso || '') !== Date.parse(game.kickoff_iso || '') ||
      cutoff.sourceAsOfKickoff !== true) {
    throw new Error('Cannot archive pregame evidence without an exact, verified target-game cutoff.');
  }
  const verifiedSourceCutoff = G.modelSourceCutoff(cutoff.sourceManifest, cutoff.targetKickoffIso);
  if (!verifiedSourceCutoff.sourceAsOfKickoff) {
    throw new Error('Cannot archive pregame evidence without an exact, verified target-game cutoff; the source registry rejected one or more required feeds.');
  }
  if (!Array.isArray(cutoff.eligibleGameIds) || !targetContext?.scheduleByGame ||
      !Array.isArray(targetContext.stats) || !Array.isArray(targetContext.pbp) ||
      !targetContext.snapsByGame) {
    throw new Error('Target-specific source inputs are incomplete; refusing to create an evidence archive.');
  }
  const sourceManifest = cutoff.sourceManifest
    ? normalizeSourceManifest(cutoff.sourceManifest, { kickoffIso: cutoff.targetKickoffIso })
    : null;
  const ftnChartingTrusted = G.isSourcePregameEligible(sourceManifest?.sources?.ftn_charting, {
    category: 'defense_allowance', kickoffIso: cutoff.targetKickoffIso,
  });
  const hasFtnChartingRows = Object.values(targetContext.ftnByGame || {})
    .some(rows => Array.isArray(rows) && rows.length > 0);
  if (!ftnChartingTrusted && hasFtnChartingRows) {
    throw new Error('Cannot archive untrusted FTN charting rows as pregame matchup evidence.');
  }
  const expectedManifestHash = sourceManifest ? sha256(Buffer.from(JSON.stringify(sourceManifest))) : null;
  if (!sourceManifest || sourceManifest.ok !== true || !sourceArchiveRef ||
      !/^[a-f0-9]{64}$/.test(String(sourceArchiveRef.sha256 || '')) ||
      !Number.isFinite(Number(sourceArchiveRef.bytes)) || Number(sourceArchiveRef.bytes) <= 0 ||
      sourceArchiveRef.pathname !== `gridiron-edge/pregame-source/${sourceArchiveRef.sha256}.tar.gz` ||
      sourceArchiveRef.sourceManifestSha256 !== expectedManifestHash) {
    throw new Error('Immutable source archive reference does not match the verified target source manifest.');
  }
  const rosterIds = new Set(rosterRows.map(row => String(row.gsis_id || '')).filter(Boolean));
  const relevantRosterHistory = rosterHistory.filter(row => rosterIds.has(String(row.gsis_id || '')));
  const relevantInjuries = injuriesRows.filter(row =>
    rosterIds.has(String(row.gsis_id || '')) &&
    Number(row.week) === Number(game.week) &&
    Number(row.season) === Number(sourceManifest.season));
  const relevantPlayers = Object.fromEntries(Object.entries(playersByGsis)
    .filter(([id]) => rosterIds.has(String(id))));
  const capturedAt = new Date().toISOString();
  const payload = {
    schemaVersion: 1,
    game: JSON.parse(JSON.stringify(game)),
    targetKickoffIso: game.kickoff_iso,
    capturedAt,
    modelVersion: cutoff.modelVersion || null,
    pregameCutoff: JSON.parse(JSON.stringify(cutoff)),
    sourceManifest: JSON.parse(JSON.stringify(sourceManifest)),
    sourceArchive: JSON.parse(JSON.stringify(sourceArchiveRef)),
    inputs: {
      eligibleGameIds: cutoff.eligibleGameIds.slice(),
      targetWeekRoster: JSON.parse(JSON.stringify(rosterRows)),
      relevantRosterHistory: JSON.parse(JSON.stringify(relevantRosterHistory)),
      targetWeekInjuries: JSON.parse(JSON.stringify(relevantInjuries)),
      playerIdentity: JSON.parse(JSON.stringify(relevantPlayers)),
    },
    decision: {
      targetStudy: evidenceClone(study, 'target study'),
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
  const localPath = path.join(outputDir, safeGameId, digest + '.json.gz');
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, compressed, { flag: 'wx' });
  return {
    schemaVersion: 1,
    gameId: String(gameId),
    targetKickoffIso: game.kickoff_iso,
    sourceManifestSha256: expectedManifestHash,
    sourceArchive: JSON.parse(JSON.stringify(sourceArchiveRef)),
    sha256: digest,
    bytes: compressed.length,
    pathname: 'gridiron-edge/pregame-evidence/' + safeGameId + '/' + digest + '.json.gz',
    contentType: 'application/gzip',
    archivedAt: capturedAt,
    workflowRunId: process.env.GITHUB_RUN_ID || null,
  };
}

module.exports = { buildPregameEvidence, buildSourceArchiveReference, normalizeSourceManifest, sha256 };
