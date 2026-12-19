'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

async function uploadReferencedOfficialSourceArtifacts({
  gapsStatePath = '/tmp/gridiron-edge/gaps-state.json',
  artifactDir = '/tmp/gridiron-edge/game-day-source',
  putImpl,
  getImpl,
  token,
  workflowRunId = process.env.GITHUB_RUN_ID || null,
} = {}) {
  if (typeof putImpl !== 'function') throw new Error('A private Blob put implementation is required.');
  if (!token) throw new Error('BLOB_READ_WRITE_TOKEN is required for source artifact upload.');
  if (!fs.existsSync(gapsStatePath)) return { uploaded: 0, reused: 0, skipped: 0 };
  const gapsState = JSON.parse(fs.readFileSync(gapsStatePath, 'utf8'));
  const refs = new Map();
  for (const row of gapsState.searchLog || []) {
    if (row.accepted !== true) continue;
    for (const source of row.sources || []) {
      if (source.kind !== 'official_game_day_inactives') continue;
      const report = source.report;
      const ref = report?.sourceArtifact;
      if (!ref) continue;
      if (ref.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(String(ref.sha256 || '')) ||
          !Number.isInteger(Number(ref.bytes)) || Number(ref.bytes) <= 0 ||
          ref.pathname !== 'gridiron-edge/game-day-source/' + ref.sha256 + '.html' ||
          report.sourceSha256 !== ref.sha256) {
        throw new Error('Invalid immutable NFL source artifact reference for ' + (row.gameId || 'unknown game') + '.');
      }
      refs.set(ref.pathname, ref);
    }
  }

  let uploaded = 0, reused = 0, skipped = 0;
  for (const ref of refs.values()) {
    const file = path.join(artifactDir, ref.sha256 + '.html');
    if (!fs.existsSync(file)) {
      if (ref.workflowRunId && String(ref.workflowRunId) === String(workflowRunId)) {
        throw new Error('New NFL source artifact is missing for ' + ref.sha256 + '.');
      }
      if (typeof getImpl !== 'function') throw new Error('Cannot independently verify previously stored NFL source artifact: Blob reader unavailable.');
      const stored = await getImpl(ref.pathname, { access: 'private', token, useCache: false });
      if (!stored || stored.statusCode !== 200 || !stored.stream) throw new Error('Previously referenced NFL source artifact is missing from private Blob: ' + ref.pathname);
      const storedBody = Buffer.from(await new Response(stored.stream).arrayBuffer());
      const storedDigest = crypto.createHash('sha256').update(storedBody).digest('hex');
      if (storedBody.length !== Number(ref.bytes) || storedDigest !== ref.sha256)
        throw new Error('Previously stored NFL source artifact failed independent digest verification: ' + ref.pathname);
      reused++;
      continue;
    }
    const body = fs.readFileSync(file);
    const digest = crypto.createHash('sha256').update(body).digest('hex');
    if (body.length !== Number(ref.bytes) || digest !== ref.sha256) {
      throw new Error('Staged NFL source artifact failed independent digest verification: ' + ref.pathname);
    }
    await putImpl(ref.pathname, body, {
      access: 'private', token, addRandomSuffix: false, allowOverwrite: false,
      contentType: ref.contentType || 'text/html; charset=utf-8', cacheControlMaxAge: 60,
    });
    uploaded++;
  }
  return { uploaded, reused, skipped, references: refs.size };
}

module.exports = { uploadReferencedOfficialSourceArtifacts };
