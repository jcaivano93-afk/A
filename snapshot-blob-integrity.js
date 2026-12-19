'use strict';
const crypto = require('crypto');
const zlib = require('zlib');

function validateSnapshotBuffer(input) {
  const body = Buffer.isBuffer(input) ? input : Buffer.from(input || []);
  if (!body.length) throw new Error('Snapshot Blob is empty.');
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  let jsonBytes;
  try { jsonBytes = zlib.gunzipSync(body); }
  catch (error) { throw new Error('Snapshot Blob is not a valid gzip archive: ' + error.message); }
  let snapshot;
  try { snapshot = JSON.parse(jsonBytes.toString('utf8')); }
  catch (error) { throw new Error('Snapshot Blob does not contain valid JSON: ' + error.message); }
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('Snapshot JSON must be a top-level object.');
  }
  return { bytes: body.length, sha256, uncompressedBytes: jsonBytes.length,
    topLevelEntries: Object.keys(snapshot).length };
}

module.exports = { validateSnapshotBuffer };
