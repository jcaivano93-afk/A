'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const A = require('../player-adjudication');

const kickoffIso = '2026-12-20T18:00:00.000Z';
const baseAudit = {
  gsis_id: '00-001', name: 'Example Receiver', team: 'BUF', gamesInStudy: 4,
  injury: { playable: true, status: 'available', report: null, game: 'Active' },
  flags: [
    { code: 'return_after_absence', severity: 'review' },
    { code: 'no_current_injury_record', severity: 'context' },
  ],
};

function source(overrides = {}) {
  return {
    title: 'Bills confirm Example Receiver will play',
    url: 'https://www.buffalobills.com/news/example',
    finalUrl: 'https://www.buffalobills.com/news/example',
    publishedAt: '2026-12-19T16:00:00.000Z',
    sourceTimestamp: '2026-12-19T15:55:00.000Z',
    retrievedAt: '2026-12-19T16:00:00.000Z',
    contentFetched: true, contentSha256: 'a'.repeat(64), teamCode: 'BUF',
    fullText: 'The Buffalo Bills confirmed Example Receiver will play in Sunday game after returning from injury.',
    ...overrides,
  };
}

test('only a pre-kickoff official source with matching player and team can clear a return flag', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source()], kickoffIso });
  assert.equal(result.status, 'verified_with_official_source');
  assert.equal(result.cleared, true);
  assert.equal(result.unresolvedFlags.length, 0);
  assert.equal(result.evidence[0].finding, 'official_available_or_elevated');
});

test('non-official source cannot clear a player even when wording is positive', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    url: 'https://sports-rumors.example/story', finalUrl: 'https://sports-rumors.example/story',
  })], kickoffIso });
  assert.equal(result.cleared, false);
  assert.equal(result.status, 'unresolved');
});

test('wrong-team article cannot clear a player', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    fullText: 'The Miami Dolphins confirmed Example Receiver will play Sunday.',
  })], kickoffIso });
  assert.equal(result.cleared, false);
});

test('Google News discovery after retrieval cannot be used as pregame evidence', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    discoveryProvider: 'google_news_rss',
    discoveryQuery: 'site:buffalobills.com Example Receiver',
    discoveryPublishedAt: '2026-12-19T15:50:00.000Z',
    discoveredAt: '2026-12-19T16:01:00.000Z',
    retrievedAt: '2026-12-19T16:00:00.000Z',
  })], kickoffIso });
  assert.equal(result.cleared, false);
  assert.equal(result.evidence[0].beforeKickoff, false);
  assert.equal(result.evidence[0].discoveryTimingStatus, 'discovery_after_retrieval');
});

test('valid pre-kickoff Google News discovery remains eligible after publisher verification', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    discoveryProvider: 'google_news_rss',
    discoveryQuery: 'site:buffalobills.com Example Receiver',
    discoveryPublishedAt: '2026-12-19T15:50:00.000Z',
    discoveredAt: '2026-12-19T15:55:00.000Z',
    retrievedAt: '2026-12-19T16:00:00.000Z',
  })], kickoffIso });
  assert.equal(result.cleared, true);
  assert.equal(result.evidence[0].discoveryTimingStatus, 'pregame_discovered');
});

test('a post-kickoff publisher timestamp cannot be replaced by a pre-kickoff Google News timestamp', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    publishedAt: '2026-12-19T16:00:00.000Z',
    sourceTimestamp: '2026-12-20T19:00:00.000Z',
    retrievedAt: '2026-12-20T19:05:00.000Z',
  })], kickoffIso });
  assert.equal(result.cleared, false);
  assert.equal(result.evidence[0].beforeKickoff, false);
});

test('a Google News timestamp cannot replace a missing publisher timestamp', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    publishedAt: '2026-12-19T16:00:00.000Z',
    sourceTimestamp: null,
  })], kickoffIso });
  assert.equal(result.cleared, false);
  assert.equal(result.evidence[0].beforeKickoff, false);
  assert.equal(result.evidence[0].sourceTimestamp, null);
});

test('practice participation alone does not clear game availability', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    fullText: 'The Buffalo Bills say Example Receiver was a full participant in practice Friday.',
  })], kickoffIso });
  assert.equal(result.cleared, false);
  assert.equal(result.evidence[0].finding, 'official_practice_update_only');
});

test('doubtful status remains an exclusion even when an official article says the player will play', () => {
  const doubtfulAudit = {
    ...baseAudit,
    injury: { playable: null, status: 'doubtful', report: 'Doubtful', game: 'Doubtful' },
    flags: [{ code: 'questionable_medical_status', severity: 'block' }],
  };
  const result = A.adjudicateSources({
    audit: doubtfulAudit,
    sources: [source()],
    kickoffIso,
  });
  assert.equal(result.medicalBlocked, true);
  assert.equal(result.cleared, false);
  assert.equal(result.status, 'confirmed_out');
  assert.equal(result.decision, 'exclude');
  const applied = A.applyAdjudication({ ...doubtfulAudit }, result);
  assert.equal(applied.hardOut, true);
  assert.equal(applied.injury.status, 'doubtful',
    'the original doubtful designation remains visible rather than being rewritten as an official OUT report');
  assert.equal(applied.injury.playable, false);
  assert.equal(applied.decision, 'exclude');
});

test('official out report overrides a positive eligibility record', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    fullText: 'The Buffalo Bills ruled out Example Receiver for Sunday.',
  })], kickoffIso });
  assert.equal(result.status, 'confirmed_out');
  assert.equal(result.decision, 'exclude');
});

test('official starter confirmation can resolve depth and low-snap role flags', () => {
  const audit = { ...baseAudit, flags: [
    { code: 'depth_chart_change_or_depth', severity: 'review' },
    { code: 'low_recent_snap_share', severity: 'review' },
  ] };
  const result = A.adjudicateSources({ audit, sources: [source({
    fullText: 'The Buffalo Bills announced Example Receiver will start at wide receiver Sunday.',
  })], kickoffIso });
  assert.equal(result.cleared, true);
  assert.equal(result.resolvedFlags.length, 2);
});

test('publisher article evidence hashes the exact original response bytes', async () => {
  const html = '<html><head><meta property="article:published_time" content="2026-12-19T15:55:00.000Z"></head><body><article><p>Example Receiver will play.</p></article></body></html>';
  const rawBytes = Buffer.from(html, 'utf8');
  const exactArrayBuffer = rawBytes.buffer.slice(
    rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength,
  );
  const fetched = await A.fetchArticle(source(), {
    kickoffIso,
    fetchImpl: async () => ({
      ok: true,
      url: 'https://www.buffalobills.com/news/example',
      arrayBuffer: async () => exactArrayBuffer,
    }),
  });
  assert.equal(fetched.fetchStatus, 'fetched');
  assert.equal(fetched.contentSha256, crypto.createHash('sha256').update(rawBytes).digest('hex'));
});

test('article text extraction keeps the article body and strips markup', () => {
  const text = A.extractArticleText('<html><head><title>Report</title></head><body><article><p>Example Receiver will play.</p></article></body></html>');
  assert.match(text, /Report/);
  assert.match(text, /Example Receiver will play/);
  assert.doesNotMatch(text, /<p>/);
});

test('status of another player in the same article cannot clear the audited player', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    fullText: 'Josh Allen will play Sunday. Example Receiver is still questionable for the Buffalo Bills.',
  })], kickoffIso });
  assert.equal(result.cleared, false);
});

test('official game elevation can verify a newly called-up player with zero season appearances', () => {
  const audit = { ...baseAudit, gamesInStudy: 0, flags: [
    { code: 'short_history', severity: 'review' },
  ] };
  const result = A.adjudicateSources({ audit, sources: [source({
    fullText: 'The Buffalo Bills elevated Example Receiver from the practice squad to the active roster for the game.',
  })], kickoffIso });
  assert.equal(result.cleared, true);
  assert.equal(result.status, 'verified_with_official_source');
  assert.ok(result.cautions.some(c => c.includes('limited statistical sample')));
});

test('RSS headline or snippet cannot clear a player when the publisher page was not fetched', () => {
  const result = A.adjudicateSources({ audit: baseAudit, sources: [source({
    fullText: undefined, snippet: 'Example Receiver will play Sunday for the Buffalo Bills.',
    fetchStatus: 'http_404',
  })], kickoffIso });
  assert.equal(result.cleared, false);
  assert.equal(result.evidence[0].pageFetched, false);
});
