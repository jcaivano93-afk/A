'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { searchPlayerNews } = require('../player-news-search');

test('player search fetches original article and applies official source adjudication', async () => {
  const xml = '<?xml version="1.0"?><rss><channel><item>' +
    '<title>Bills confirm Example Receiver will play</title>' +
    '<link>https://www.buffalobills.com/news/example-receiver</link>' +
    '<pubDate>Sat, 19 Dec 2026 16:00:00 GMT</pubDate>' +
    '<source>BuffaloBills.com</source>' +
    '<description>Example Receiver status update</description>' +
    '</item></channel></rss>';
  const calls = [];
  const fetchImpl = async url => {
    calls.push(String(url));
    if (String(url).includes('news.google.com')) return new Response(xml, { status: 200 });
    return new Response('<html><head><meta property="article:published_time" content="2026-12-19T15:55:00.000Z"><title>Buffalo Bills report</title></head><body><article><p>The Buffalo Bills confirmed Example Receiver will play Sunday.</p></article></body></html>', { status: 200 });
  };
  const audit = {
    gsis_id: 'integration-unique-player', name: 'Example Receiver', team: 'BUF', gamesInStudy: 4,
    injury: { playable: true }, flags: [{ code: 'return_after_absence', severity: 'review' }],
    searchQueries: ['"Example Receiver" BUF NFL injury practice status 2026 week 16 integration-check-20261216-unique'],
    reviewRequired: true, hardOut: false,
  };
  const result = await searchPlayerNews({
    audit, gameId: 'integration-game-unique', kickoffIso: '2026-12-20T18:00:00.000Z', fetchImpl,
  });
  assert.equal(calls.length, 2, JSON.stringify({ calls, status: result.status, results: result.results, error: result.error, query: result.query }));
  assert.equal(result.status, 'verified_with_official_source');
  assert.equal(result.adjudication.cleared, true);
  assert.equal(audit.reviewRequired, false);
  assert.equal(audit.status, 'verified_with_official_source');
});


test('a pre-kickoff Google News pubDate cannot make a post-kickoff publisher page eligible', async () => {
  const xml = '<?xml version="1.0"?><rss><channel><item>' +
    '<title>Bills confirm Example Receiver will play</title>' +
    '<link>https://www.buffalobills.com/news/example-receiver</link>' +
    '<pubDate>Sat, 19 Dec 2026 16:00:00 GMT</pubDate>' +
    '<source>BuffaloBills.com</source>' +
    '<description>Example Receiver status update</description>' +
    '</item></channel></rss>';
  const fetchImpl = async url => {
    if (String(url).includes('news.google.com')) return new Response(xml, { status: 200 });
    return new Response('<html><head><meta property="article:published_time" content="2026-12-20T18:30:00.000Z"><title>Buffalo Bills report</title></head><body><article><p>The Buffalo Bills confirmed Example Receiver will play Sunday.</p></article></body></html>', { status: 200 });
  };
  const audit = {
    gsis_id: 'integration-late-publisher-player', name: 'Example Receiver', team: 'BUF', gamesInStudy: 4,
    injury: { playable: true }, flags: [{ code: 'return_after_absence', severity: 'review' }],
    searchQueries: ['"Example Receiver" BUF NFL injury practice status 2026 week 16 late-publisher-check-unique'],
    reviewRequired: true, hardOut: false,
  };
  const result = await searchPlayerNews({
    audit, gameId: 'integration-late-publisher-game', kickoffIso: '2026-12-20T18:00:00.000Z', fetchImpl,
  });
  assert.equal(result.adjudication.cleared, false);
  assert.equal(audit.reviewRequired, true);
  assert.equal(result.adjudication.evidence[0].beforeKickoff, false);
  assert.equal(result.adjudication.evidence[0].discoveryPublishedAt, '2026-12-19T16:00:00.000Z');
  assert.equal(result.adjudication.evidence[0].sourceTimestamp, '2026-12-20T18:30:00.000Z');
});