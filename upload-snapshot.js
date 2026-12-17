'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { put } = require('@vercel/blob');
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
  // Upload content-addressed pregame evidence before the state file that references it.
  // If any archive is absent or corrupt, fail before persisting frozen state.
  const automationStatePath = path.join(STATE, 'automation-state.json');
  if (fs.existsSync(automationStatePath)) {
    const automationState = JSON.parse(fs.readFileSync(automationStatePath, 'utf8'));
    const archived = new Map();
    for (const [gameId, entry] of Object.entries(automationState.frozen || {})) {
      const ref = entry?.evidenceArchive;
      if (!ref) continue; // Legacy freezes remain readable but are not retroactively verifiable.
      if (String(ref.gameId) !== String(gameId) || !/^[a-f0-9]{64}$/.test(String(ref.sha256 || '')) ||
          !Number.isFinite(Number(ref.bytes)) || Number(ref.bytes) <= 0 ||
          ref.pathname !== `gridiron-edge/pregame-evidence/${encodeURIComponent(String(gameId))}/${ref.sha256}.json.gz`) {
        throw new Error(`Invalid immutable evidence reference for frozen game ${gameId}.`);
      }
      const file = path.join(STATE, 'pregame-evidence', encodeURIComponent(String(gameId)), ref.sha256 + '.json.gz');
      if (!fs.existsSync(file)) throw new Error(`Staged pregame evidence archive is missing for ${gameId}.`);
      const body = fs.readFileSync(file);
      const digest = crypto.createHash('sha256').update(body).digest('hex');
      if (digest !== ref.sha256 || body.length !== Number(ref.bytes)) {
        throw new Error(`Staged pregame evidence archive failed integrity validation for ${gameId}.`);
      }
      archived.set(ref.pathname, { file, body });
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
    console.log(`Uploaded ${pathname} (${(body.length / 1024 / 1024).toFixed(2)} MB).`);
  }
  console.log(`Uploaded ${files.length} objects (one compressed snapshot plus durable state).`);
})().catch(err => { console.error(err); process.exit(1); });
