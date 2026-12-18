'use strict';
const assert = require('node:assert/strict');
const { createSnapshotLoader } = require('./snapshot-cache');

(async () => {
  let time = 1000;
  let calls = 0;
  const load = createSnapshotLoader({ ttlMs: 15000, now: () => time, load: async () => ({ version: ++calls }) });
  const [a, b] = await Promise.all([load(), load()]);
  assert.equal(a.version, 1, 'first request loads the snapshot');
  assert.equal(b.version, 1, 'concurrent requests share one in-flight read');
  assert.equal(calls, 1);
  time += 14999;
  assert.equal((await load()).version, 1, 'cached snapshot is reused within TTL');
  assert.equal(calls, 1);
  time += 1;
  assert.equal((await load()).version, 2, 'new snapshot is fetched when TTL expires');
  assert.equal(calls, 2);

  let attempts = 0;
  const retry = createSnapshotLoader({ ttlMs: 15000, now: () => time, load: async () => {
    attempts++;
    if (attempts === 1) throw new Error('temporary Blob read failure');
    return { ok: true };
  } });
  await assert.rejects(retry(), /temporary Blob read failure/);
  assert.deepEqual(await retry(), { ok: true }, 'failed reads are not cached');
  assert.equal(attempts, 2);
  console.log('PASS snapshot cache deduplicates requests, expires, and retries failed reads');
})().catch(error => { console.error(error); process.exit(1); });
