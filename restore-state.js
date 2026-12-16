'use strict';
const fs = require('fs');
const path = require('path');
const { get } = require('@vercel/blob');
const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) throw new Error('BLOB_READ_WRITE_TOKEN is required to restore pipeline state.');
const outDir = '/tmp/gridiron-edge';
fs.mkdirSync(outDir, { recursive: true });
(async () => {
  for (const name of ['automation-state.json', 'gaps-state.json']) {
    const pathname = `gridiron-edge/state/${name}`;
    const result = await get(pathname, { access: 'private', token, useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) {
      console.log(`No prior ${name}; starting with clean state.`);
      continue;
    }
    const text = await new Response(result.stream).text();
    JSON.parse(text);
    fs.writeFileSync(path.join(outDir, name), text);
    console.log(`Restored ${name} (${Buffer.byteLength(text)} bytes).`);
  }
})().catch(err => { console.error(err); process.exit(1); });
