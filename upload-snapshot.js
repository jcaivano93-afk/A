'use strict';
const fs = require('fs');
const path = require('path');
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
