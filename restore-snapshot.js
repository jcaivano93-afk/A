'use strict';
const fs = require('fs');
const path = require('path');
const { get } = require('@vercel/blob');
const { validateSnapshotBuffer } = require('./snapshot-blob-integrity');

const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) throw new Error('BLOB_READ_WRITE_TOKEN is required to restore the snapshot.');
const pathname = 'gridiron-edge/snapshot.json.gz';
const outDir = '/tmp/gridiron-edge';
fs.mkdirSync(outDir, { recursive: true });

(async () => {
  const result = await get(pathname, { access: 'private', token, useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) {
    if (process.env.REQUIRE_SNAPSHOT_RESTORE === '1') {
      throw new Error('Required prior snapshot Blob is missing; read-back verification cannot pass.');
    }
    console.log('No prior snapshot Blob exists; skipping first-run snapshot restore.');
    return;
  }
  const body = Buffer.from(await new Response(result.stream).arrayBuffer());
  const integrity = validateSnapshotBuffer(body);
  fs.writeFileSync(path.join(outDir, 'snapshot.json.gz'), body);
  console.log('Restored ' + pathname + ' (' + integrity.bytes + ' bytes; sha256 ' +
    integrity.sha256 + '; decompressed ' + integrity.uncompressedBytes +
    ' bytes; ' + integrity.topLevelEntries + ' top-level entries; gzip and JSON valid).');
})().catch(error => { console.error(error); process.exit(1); });
