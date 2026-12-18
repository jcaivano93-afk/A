'use strict';

// Deduplicate concurrent reads while allowing long-lived serverless instances
// to see Blob snapshots published by scheduled workflows without a redeploy.
function createSnapshotLoader({ load, ttlMs = 15_000, now = Date.now }) {
  if (typeof load !== 'function') throw new TypeError('Snapshot loader requires a load function.');
  let cachedPromise = null;
  let loadedAt = 0;
  return function loadSnapshot() {
    if (!cachedPromise || now() - loadedAt >= ttlMs) {
      loadedAt = now();
      cachedPromise = Promise.resolve().then(load).catch(error => {
        cachedPromise = null;
        loadedAt = 0;
        throw error;
      });
    }
    return cachedPromise;
  };
}

module.exports = { createSnapshotLoader };
