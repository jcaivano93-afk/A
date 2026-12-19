'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { put, get } = require('@vercel/blob');
const ROOT = path.join(__dirname, 'snapshot');
const STATE = '/tmp/gridiron-edge';
const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) throw new Error('BLOB_READ_WRITE_TOKEN is required.');
const bundle = path.join(ROOT, 'snapshot.json.gz');
if (!fs.existsSync(bundle) || !fs.existsSync(path.join(ROOT, 'manifest.json'))) {
  throw new Error('No validated compressed snapshot found.');
}
(async () => {
  const rawData = path.join(STATE, 'raw-data.tar.gz');
  if (!fs.existsSync(rawData)) throw new Error('Validated raw-data archive is missing. Run npm run pack:data first.');
  // Upload the shared immutable source-data archive first, then each game-specific
  // evidence manifest, and only afterward persist automation state that references them.
  // Upload the exact NFL publisher HTML before uploading evidence packages that reference it.
  const { uploadReferencedOfficialSourceArtifacts } = require('./game-day-source-artifacts');
  const artifactUpload = await uploadReferencedOfficialSourceArtifacts({
    gapsStatePath: path.join(STATE, 'gaps-state.json'),
    artifactDir: path.join(STATE, 'game-day-source'),
    putImpl: put, getImpl: get, token, workflowRunId: process.env.GITHUB_RUN_ID || null,
  });
  console.log(`Uploaded ${artifactUpload.uploaded} immutable NFL source artifacts; independently verified ${artifactUpload.reused} existing private Blob artifacts.`);
  const automationStatePath = path.join(STATE, 'automation-state.json');
  if (fs.existsSync(automationStatePath)) {
    const automationState = JSON.parse(fs.readFileSync(automationStatePath, 'utf8'));
    const archived = new Map();
    const sourceArchives = new Map();
    for (const [gameId, entry] of Object.entries(automationState.frozen || {})) {
      const ref = entry?.evidenceArchive;
      if (!ref) continue; // Legacy freezes remain readable but are not retroactively verifiable.
      if (String(ref.gameId) !== String(gameId) || !/^[a-f0-9]{64}$/.test(String(ref.sha256 || '')) ||
          !Number.isFinite(Number(ref.bytes)) || Number(ref.bytes) <= 0 ||
          ref.pathname !== `gridiron-edge/pregame-evidence/${encodeURIComponent(String(gameId))}/${ref.sha256}.json.gz`) {
        throw new Error(`Invalid immutable evidence reference for frozen game ${gameId}.`);
      }
      const file = path.join(STATE, 'pregame-evidence', encodeURIComponent(String(gameId)), ref.sha256 + '.json.gz');
      // Evidence archives from prior successful workflow runs are already durable
      // in Blob. A reference created by this workflow must still have its staged file.
      if (!fs.existsSync(file)) {
        if (ref.workflowRunId && String(ref.workflowRunId) === String(process.env.GITHUB_RUN_ID)) {
          throw new Error(`Newly frozen evidence archive is missing for ${gameId}.`);
        }
        continue;
      }
      const sourceRef = ref.sourceArchive;
      if (!sourceRef || !/^[a-f0-9]{64}$/.test(String(sourceRef.sha256 || '')) ||
          !Number.isFinite(Number(sourceRef.bytes)) || Number(sourceRef.bytes) <= 0 ||
          sourceRef.pathname !== `gridiron-edge/pregame-source/${sourceRef.sha256}.tar.gz` ||
          sourceRef.sourceManifestSha256 !== ref.sourceManifestSha256) {
        throw new Error(`Invalid shared source archive reference for frozen game ${gameId}.`);
      }
      sourceArchives.set(sourceRef.pathname, sourceRef);
      const body = fs.readFileSync(file);
      const digest = crypto.createHash('sha256').update(body).digest('hex');
      if (digest !== ref.sha256 || body.length !== Number(ref.bytes)) {
        throw new Error(`Staged pregame evidence archive failed integrity validation for ${gameId}.`);
      }
      archived.set(ref.pathname, { body });
    }
    if (sourceArchives.size) {
      const sourceFile = path.join(STATE, 'pregame-source.tar.gz');
      if (!fs.existsSync(sourceFile)) throw new Error('Staged immutable pregame source archive is missing.');
      const sourceBody = fs.readFileSync(sourceFile);
      const sourceDigest = crypto.createHash('sha256').update(sourceBody).digest('hex');
      const currentSourceRef = [...sourceArchives.values()].find(ref => ref.sha256 === sourceDigest && Number(ref.bytes) === sourceBody.length);
      if (!currentSourceRef || sourceArchives.size !== 1) {
        throw new Error('New game evidence does not consistently reference this run\'s source archive.');
      }
      // The pathname is content-addressed: re-uploading it can only write the
      // exact same bytes after the SHA-256 and byte-count checks above.
      await put(currentSourceRef.pathname, sourceBody, { access: 'private', token, addRandomSuffix: false,
        allowOverwrite: true, contentType: 'application/gzip', cacheControlMaxAge: 60 });
      console.log(`Uploaded content-addressed source archive ${currentSourceRef.pathname} (${(sourceBody.length / 1024 / 1024).toFixed(2)} MB).`);
    }
    for (const [pathname, item] of archived) {
      await put(pathname, item.body, { access: 'private', token, addRandomSuffix: false,
        allowOverwrite: false, contentType: 'application/gzip', cacheControlMaxAge: 60 });
      console.log(`Uploaded immutable pregame evidence ${pathname} (${(item.body.length / 1024).toFixed(1)} KB).`);
    }
  }
  const files = [
    { file: rawData, pathname: 'gridiron-edge/raw-data.tar.gz', contentType: 'application/gzip' }
  ];
  for (const name of ['automation-state.json', 'gaps-state.json']) {
    const file = path.join(STATE, name);
    if (fs.existsSync(file)) files.push({ file, pathname: `gridiron-edge/state/${name}`, contentType: 'application/json' });
  }
  files.push({ file: bundle, pathname: 'gridiron-edge/snapshot.json.gz', contentType: 'application/gzip' });
  for (const {file, pathname, contentType} of files) {
    const body = fs.readFileSync(file);
    await put(pathname, body, { access: 'private', token, addRandomSuffix: false,
      allowOverwrite: true, contentType, cacheControlMaxAge: 60 });
    const sha256 = crypto.createHash('sha256').update(body).digest('hex');
    console.log(`Uploaded ${pathname} (${body.length} bytes; ${(body.length / 1024 / 1024).toFixed(2)} MB; sha256 ${sha256}).`);
  }
  console.log(`Uploaded ${files.length} objects (one compressed snapshot plus durable state).`);
})().catch(err => { console.error(err); process.exit(1); });
