'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const { validateSnapshotBuffer } = require('./snapshot-blob-integrity');

test('validates gzip snapshot JSON and returns exact byte count and SHA-256', () => {
  const body = zlib.gzipSync(Buffer.from(JSON.stringify({ manifest: {}, games: [], players: [] })));
  const result = validateSnapshotBuffer(body);
  assert.equal(result.bytes, body.length);
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
  assert.ok(result.uncompressedBytes > 0);
  assert.equal(result.topLevelEntries, 3);
});

test('rejects empty snapshot bytes', () => {
  assert.throws(() => validateSnapshotBuffer(Buffer.alloc(0)), /empty/);
});

test('rejects non-gzip snapshot bytes', () => {
  assert.throws(() => validateSnapshotBuffer(Buffer.from('not gzip')), /valid gzip/);
});

test('rejects gzip archives containing invalid JSON', () => {
  assert.throws(() => validateSnapshotBuffer(zlib.gzipSync(Buffer.from('{broken'))), /valid JSON/);
});

test('rejects JSON arrays because the snapshot bundle must be an object', () => {
  assert.throws(() => validateSnapshotBuffer(zlib.gzipSync(Buffer.from('[]'))), /top-level object/);
});
