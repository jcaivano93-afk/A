'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { gunzipSync } = require('zlib');
const { get } = require('@vercel/blob');
const { validateSnapshotBuffer } = require('./snapshot-blob-integrity');

const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) throw new Error('BLOB_READ_WRITE_TOKEN is required for independent Blob read-back.');

const EXPECTED = [
  { pathname: 'gridiron-edge/raw-data.tar.gz', bytes: 25882544, sha256: '7d16b5d4b9674e029ffb8b3a7699ee73d60d20d22d4798d8cbbbec5a876e9506', kind: 'raw-data' },
  { pathname: 'gridiron-edge/state/automation-state.json', bytes: 1405887, sha256: '5dd4ea1bf025dad4755ad4be3a7add37a9d7800b7fbae7801049c22c5f01737d', kind: 'json' },
  { pathname: 'gridiron-edge/state/gaps-state.json', bytes: 803348, sha256: '7441c1ab3d7a7a9e49b6bfaca6617d3cd45bb5616d84d86b09541fb763cfd6e6', kind: 'json' },
  { pathname: 'gridiron-edge/snapshot.json.gz', bytes: 1363450, sha256: '6fe6222e9c4143108021e00a9e235dc9335338c8ee1388c5ae4dfbde7c6b5d77', kind: 'snapshot' },
];

async function readPrivateBlob(pathname) {
  const result = await get(pathname, { access: 'private', token, useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) {
    throw new Error('Private Blob object is missing or unreadable: ' + pathname);
  }
  return Buffer.from(await new Response(result.stream).arrayBuffer());
}

(async () => {
  const dir = '/tmp/gridiron-edge-independent-readback';
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const downloaded = new Map();

  for (const item of EXPECTED) {
    const body = await readPrivateBlob(item.pathname);
    const digest = crypto.createHash('sha256').update(body).digest('hex');
    if (body.length !== item.bytes || digest !== item.sha256) {
      throw new Error('Read-back integrity mismatch for ' + item.pathname +
        ': got ' + body.length + ' bytes / ' + digest +
        '; expected ' + item.bytes + ' bytes / ' + item.sha256);
    }
    downloaded.set(item.pathname, body);
    console.log('BLOB_READBACK_INTEGRITY_VERIFIED ' + JSON.stringify({
      pathname: item.pathname, bytes: body.length, sha256: digest
    }));

    if (item.kind === 'json') JSON.parse(body.toString('utf8'));
    if (item.kind === 'snapshot') {
      const result = validateSnapshotBuffer(body);
      console.log('BLOB_READBACK_SNAPSHOT_VALIDATED ' + JSON.stringify({
        compressedBytes: result.bytes, uncompressedBytes: result.uncompressedBytes,
        topLevelEntries: result.topLevelEntries
      }));
    }
  }

  const archivePath = path.join(dir, 'raw-data.tar.gz');
  fs.writeFileSync(archivePath, downloaded.get('gridiron-edge/raw-data.tar.gz'));
  const entries = execFileSync('tar', ['-tzf', archivePath], { encoding: 'utf8' })
    .split(/\\r?\\n/).filter(Boolean);
  if (entries.some(name => name.startsWith('/') || name.split('/').includes('..'))) {
    throw new Error('Raw NFL archive contains an unsafe path.');
  }
  const required = ['stats_player','pbp','snap_counts','schedules','weekly_rosters','depth_charts','injuries','ftn_charting','players'];
  for (const name of required) {
    if (!entries.some(entry => entry === 'data/' + name + '.json' || entry.endsWith('/data/' + name + '.json'))) {
      throw new Error('Read-back raw NFL archive is missing data/' + name + '.json');
    }
  }
  const extractDir = path.join(dir, 'extract');
  fs.mkdirSync(extractDir, { recursive: true });
  execFileSync('tar', ['-xzf', archivePath, '-C', extractDir]);
  for (const name of required) {
    const file = path.join(extractDir, 'data', name + '.json');
    if (!fs.existsSync(file)) throw new Error('Extracted raw NFL archive is missing ' + name + '.json');
    JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  console.log('BLOB_READBACK_RAW_DATA_VALIDATED ' + JSON.stringify({
    requiredDatasets: required.length, archiveEntries: entries.length
  }));
  console.log('BLOB_READBACK_ALL_FOUR_OBJECTS_VERIFIED');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
