'use strict';

const G = require('./gaps');
const Adjudication = require('./player-adjudication');

function xmlText(block, tag) {
  const match = block.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>'));
  if (!match) return '';
  return match[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, ' ').trim();
}

function parseRss(xml) {
  const items = [];
  for (const block of xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) || []) {
    const title = xmlText(block, 'title');
    const link = xmlText(block, 'link');
    const publishedAt = xmlText(block, 'pubDate');
    const source = xmlText(block, 'source');
    const snippet = xmlText(block, 'description');
    if (!title || !link) continue;
    const timestamp = publishedAt ? Date.parse(publishedAt) : NaN;
    const discoveryPublishedAt = Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
    items.push({ title, url: link, source: source || null,
      publishedAt: discoveryPublishedAt, discoveryPublishedAt, snippet });
  }
  return items;
}

async function searchPlayerNews({ audit, gameId, kickoffIso, queryIndex = 0, fetchImpl = fetch }) {
  const query = audit.searchQueries?.[queryIndex] || audit.searchQueries?.[0];
  if (!query) return { status: 'not_required', results: [], query: null };
  const budget = G.canSearch({ gameId, query });
  if (!budget.ok) return { status: 'budget_limited', reason: budget.reason, results: [], query };
  const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(query) + '&hl=en-US&gl=US&ceid=US:en';
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'GridironEdge/1.0 (player-status research)' } });
    if (!response.ok) throw new Error('Google News RSS HTTP ' + response.status);
    const xml = await response.text();
    const all = parseRss(xml);
    const kickoff = kickoffIso ? new Date(kickoffIso).getTime() : Infinity;
    const preKickoff = all.filter(item => item.discoveryPublishedAt && new Date(item.discoveryPublishedAt).getTime() < kickoff);
    const currentSeason = preKickoff.filter(item => new Date(item.discoveryPublishedAt).getUTCFullYear() === 2026);
    const results = currentSeason.sort((a, b) => new Date(b.discoveryPublishedAt) - new Date(a.discoveryPublishedAt)).slice(0, 8);
    // Fetch a small, bounded number of original publisher pages. RSS headlines
    // and snippets alone are never enough to clear a player.
    const discoveredAt = new Date().toISOString();
    const fetchedSources = await Promise.all(results.slice(0, 3).map(source => Adjudication.fetchArticle({
      ...source, teamCode: audit.team, discoveryProvider: 'google_news_rss',
      discoveryQuery: query, discoveredAt,
      discoveryPublishedAt: source.discoveryPublishedAt,
    }, { fetchImpl, kickoffIso })));
    const adjudication = Adjudication.adjudicateSources({ audit, sources: fetchedSources, kickoffIso });
    Adjudication.applyAdjudication(audit, adjudication);
    G.recordSearch({
      gameId, gsisId: audit.gsis_id, query, resultUrl: results[0]?.url || null,
      sources: adjudication.evidence,
      publishedAt: results[0]?.discoveryPublishedAt || null,
      discoveryProvider: 'google_news_rss',
      discoveryPublishedAt: results[0]?.discoveryPublishedAt || null,
      discoveredAt, kickoffIso,
      accepted: results.length > 0,
      rejectReason: results.length ? null : (all.length ? 'no 2026 pre-kickoff results' : 'no search results'),
    });
    return {
      status: results.length ? adjudication.status : 'no_pre_kickoff_results',
      query, results: fetchedSources, adjudication,
      rejectedAfterKickoff: all.length - preKickoff.length,
    };
  } catch (error) {
    return { status: 'search_failed', query, results: [], error: String(error) };
  }
}

module.exports = { searchPlayerNews, parseRss };
