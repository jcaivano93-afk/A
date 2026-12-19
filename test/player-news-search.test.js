'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRss } = require('../player-news-search');

test('Google News RSS parser retains article title, source, URL, date and snippet', () => {
  const xml = '<?xml version="1.0"?><rss><channel><item>' +
    '<title><![CDATA[Example Receiver returns to practice - NFL.com]]></title>' +
    '<link>https://example.com/story</link>' +
    '<pubDate>Tue, 15 Dec 2026 18:00:00 GMT</pubDate>' +
    '<source url="https://example.com">NFL.com</source>' +
    '<description><![CDATA[Receiver was a full participant Tuesday.]]></description>' +
    '</item></channel></rss>';
  const results = parseRss(xml);
  assert.equal(results.length, 1);
  assert.match(results[0].title, /returns to practice/);
  assert.equal(results[0].url, 'https://example.com/story');
  assert.equal(results[0].source, 'NFL.com');
  assert.equal(results[0].publishedAt, '2026-12-15T18:00:00.000Z');
  assert.equal(results[0].discoveryPublishedAt, '2026-12-15T18:00:00.000Z',
    'Google News pubDate is discovery metadata, not the publisher page timestamp');
  assert.match(results[0].snippet, /full participant/);
});
