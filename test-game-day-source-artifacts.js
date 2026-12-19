'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { uploadReferencedOfficialSourceArtifacts } = require('./game-day-source-artifacts');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gridiron-source-artifact-'));
  const gapsStatePath = path.join(root, 'gaps-state.json');
  const artifactDir = path.join(root, 'game-day-source');
  fs.mkdirSync(artifactDir, { recursive: true });
  const bytes = Buffer.from('<html><title>Original NFL publisher article</title></html>');
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const ref = { schemaVersion: 1, sha256, bytes: bytes.length,
    pathname: 'gridiron-edge/game-day-source/' + sha256 + '.html',
    contentType: 'text/html; charset=utf-8', workflowRunId: 'run-123' };
  fs.writeFileSync(path.join(artifactDir, sha256 + '.html'), bytes);
  fs.writeFileSync(gapsStatePath, JSON.stringify({ searchLog: [{
    gameId: 'game-123', accepted: true,
    sources: [{ kind: 'official_game_day_inactives', report: { sourceSha256: sha256, sourceArtifact: ref } }],
  }] }));
  return { root, gapsStatePath, artifactDir, bytes, ref };
}

test('uploads only verified exact source bytes to private content-addressed Blob without overwrite', async () => {
  const f = fixture();
  const calls = [];
  const result = await uploadReferencedOfficialSourceArtifacts({
    gapsStatePath: f.gapsStatePath, artifactDir: f.artifactDir, token: 'test-token', workflowRunId: 'run-123',
    putImpl: async (...args) => calls.push(args),
    getImpl: async () => ({ statusCode: 404, stream: null }),
  });
  assert.equal(result.uploaded, 1);
  assert.equal(result.references, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], f.ref.pathname);
  assert.equal(calls[0][1].equals(f.bytes), true);
  assert.equal(calls[0][2].access, 'private');
  assert.equal(calls[0][2].allowOverwrite, false);
  assert.equal(calls[0][2].addRandomSuffix, false);
});

test('rejects staged bytes whose digest or byte count differs from the immutable reference', async () => {
  const f = fixture();
  fs.writeFileSync(path.join(f.artifactDir, f.ref.sha256 + '.html'), '<html>tampered</html>');
  await assert.rejects(() => uploadReferencedOfficialSourceArtifacts({
    gapsStatePath: f.gapsStatePath, artifactDir: f.artifactDir, token: 'test-token', workflowRunId: 'run-123',
    putImpl: async () => { throw new Error('must not upload unverified bytes'); },
    getImpl: async () => ({ statusCode: 404, stream: null }),
  }), /failed independent digest verification/);
});

test('fails when a newly created source artifact is absent from the staging directory', async () => {
  const f = fixture();
  fs.unlinkSync(path.join(f.artifactDir, f.ref.sha256 + '.html'));
  await assert.rejects(() => uploadReferencedOfficialSourceArtifacts({
    gapsStatePath: f.gapsStatePath, artifactDir: f.artifactDir, token: 'test-token', workflowRunId: 'run-123',
    putImpl: async () => { throw new Error('must not upload missing artifact'); },
    getImpl: async () => ({ statusCode: 404, stream: null }),
  }), /New NFL source artifact is missing/);
});

test('independently verifies previously uploaded private Blob artifacts when no local copy is staged', async () => {
  const f = fixture();
  fs.unlinkSync(path.join(f.artifactDir, f.ref.sha256 + '.html'));
  const oldState = JSON.parse(fs.readFileSync(f.gapsStatePath, 'utf8'));
  oldState.searchLog[0].sources[0].report.sourceArtifact.workflowRunId = 'older-run';
  fs.writeFileSync(f.gapsStatePath, JSON.stringify(oldState));
  let putCalls = 0, getCalls = 0;
  const result = await uploadReferencedOfficialSourceArtifacts({
    gapsStatePath: f.gapsStatePath, artifactDir: f.artifactDir, token: 'test-token', workflowRunId: 'run-123',
    putImpl: async () => { putCalls++; },
    getImpl: async (pathname, options) => { getCalls++; assert.equal(pathname, f.ref.pathname); assert.equal(options.access, 'private');
      return { statusCode: 200, stream: new Response(f.bytes).body }; },
  });
  assert.equal(result.uploaded, 0);
  assert.equal(result.reused, 1);
  assert.equal(getCalls, 1);
  assert.equal(putCalls, 0);
});

test('rejects missing Blob credentials rather than silently skipping durable retention', async () => {
  const f = fixture();
  await assert.rejects(() => uploadReferencedOfficialSourceArtifacts({
    gapsStatePath: f.gapsStatePath, artifactDir: f.artifactDir,
    putImpl: async () => {},
  }), /BLOB_READ_WRITE_TOKEN is required/);
});

test('fails closed when a previously referenced artifact is absent from private Blob', async () => {
  const f = fixture();
  fs.unlinkSync(path.join(f.artifactDir, f.ref.sha256 + '.html'));
  const oldState = JSON.parse(fs.readFileSync(f.gapsStatePath, 'utf8'));
  oldState.searchLog[0].sources[0].report.sourceArtifact.workflowRunId = 'older-run';
  fs.writeFileSync(f.gapsStatePath, JSON.stringify(oldState));
  await assert.rejects(() => uploadReferencedOfficialSourceArtifacts({
    gapsStatePath: f.gapsStatePath, artifactDir: f.artifactDir, token: 'test-token', workflowRunId: 'run-123',
    putImpl: async () => {}, getImpl: async () => ({ statusCode: 404, stream: null }),
  }), /Previously referenced NFL source artifact is missing/);
});
