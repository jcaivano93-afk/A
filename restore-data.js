'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { get } = require('@vercel/blob');
const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) throw new Error('BLOB_READ_WRITE_TOKEN is required to restore NFL source data.');
const tmp = '/tmp/gridiron-edge';
fs.mkdirSync(tmp, { recursive: true });
(async () => {
  const result = await get('gridiron-edge/raw-data.tar.gz', { access: 'private', token, useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) {
    console.log('No previous raw-data bundle exists. A full refresh is required before snapshot generation.');
    fs.writeFileSync(path.join(tmp, 'raw-data-restored.flag'), 'missing');
    return;
  }
  const archive = path.join(tmp, 'raw-data.tar.gz');
  fs.writeFileSync(archive, Buffer.from(await new Response(result.stream).arrayBuffer()));
  execFileSync('tar', ['-xzf', archive, '-C', __dirname], { stdio: 'inherit' });
  const required = ['stats_player','pbp','snap_counts','schedules','weekly_rosters','depth_charts','injuries','ftn_charting','players'];
  for (const name of required) {
    const file = path.join(__dirname, 'data', `${name}.json`);
    if (!fs.existsSync(file)) throw new Error(`Restored raw-data bundle is missing ${name}.json`);
    JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  fs.writeFileSync(path.join(tmp, 'raw-data-restored.flag'), 'ok');
  console.log(`Restored and parsed ${required.length} NFL source datasets.`);
})().catch(err => { console.error(err); process.exit(1); });
