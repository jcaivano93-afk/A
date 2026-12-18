'use strict';
const { get } = require('@vercel/blob');
const zlib = require('zlib');
const { cleanActiveCandidate, activePick } = require('../pregame-view');
const { app } = require('../server');
const { createSnapshotLoader } = require('../snapshot-cache');

// Workflow refreshes replace this Blob object without redeploying the API.
// Deduplicate concurrent reads, but let warm instances observe newly published
// snapshots shortly after upload instead of pinning the first read indefinitely.
const loadSnapshot = createSnapshotLoader({ ttlMs: 15_000, load: async () => {
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN is not configured.');
  const result = await get('gridiron-edge/snapshot.json.gz', { access: 'private', useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) throw new Error('No published snapshot exists yet.');
  const compressed = Buffer.from(await new Response(result.stream).arrayBuffer());
  return JSON.parse(zlib.gunzipSync(compressed).toString('utf8'));
} });

function snapshotKey(url) {
  const u = new URL(url, 'https://gridiron-edge.invalid');
  const p = u.pathname;
  if (p === '/api/state') return 'state.json';
  if (p === '/api/data') return 'data.json';
  if (p === '/api/automation') return 'automation.json';
  if (p === '/api/results/all') return 'results/all.json';
  let m = p.match(/^\/api\/(picks|props|games|results)\/(\d{1,2})$/);
  if (m) return `${m[1]}/${m[2]}.json`;
  m = p.match(/^\/api\/matchup\/([^/]+)\/([^/]+)$/);
  if (m) return `matchups/${encodeURIComponent(decodeURIComponent(m[1]))}/${encodeURIComponent(decodeURIComponent(m[2]))}.json`;
  return null;
}
function filterSnapshotPayload(key, payload) {
  if (key.startsWith('props/')) {
    const props = (payload?.props || []).map(cleanActiveCandidate).filter(Boolean);
    return { ...payload, total: props.length, props };
  }
  if (key.startsWith('matchups/')) {
    return { ...payload, pick: activePick(payload?.pick) };
  }
  if (key.startsWith('games/')) {
    const games = (payload?.games || []).map(game => ({
      ...game, bestPick: cleanActiveCandidate(game.bestPick),
    }));
    return { ...payload, games };
  }
  if (key.startsWith('picks/')) {
    const picks = (payload?.picks || []).map(card => {
      const pick = card?.pick;
      if (!pick) return card;
      const cleaned = activePick(pick);
      return cleaned ? { ...card, pick: cleaned } : null;
    }).filter(Boolean);
    return { ...payload, picks };
  }
  return payload;
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'POST' && req.url.split('?')[0] === '/api/slip/combine') return app(req, res);
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    const key = snapshotKey(req.url);
    if (!key) return res.status(404).json({ error: 'Unknown API endpoint' });
    const snapshot = await loadSnapshot();
    if (!Object.prototype.hasOwnProperty.call(snapshot, key)) {
      return res.status(503).json({ error: 'Requested data is not in the validated snapshot', code: 'SNAPSHOT_DATA_MISSING', key });
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(filterSnapshotPayload(key, snapshot[key]));
  } catch (err) {
    console.error('Gridiron Edge snapshot read failed:', err);
    return res.status(503).json({ error: 'Unable to read the validated NFL snapshot', code: 'SNAPSHOT_NOT_READY', detail: err.message });
  }
};
module.exports.filterSnapshotPayload = filterSnapshotPayload;
