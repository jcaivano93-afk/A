'use strict';
const assert = require('node:assert/strict');
const G = require('./gaps');
const { auditPlayer } = require('./player-audit');
const Adjudication = require('./player-adjudication');

const kickoffIso = '2026-12-20T18:00:00.000Z';
const now = Date.parse('2026-12-20T16:00:00.000Z');

const coreSources = {
  stats_player: { sourceId: 'espn', category: 'player_stats', url: 'https://www.espn.com/nfl/stats/player' },
  pbp: { sourceId: 'nfl_official', category: 'play_by_play', url: 'https://www.nfl.com/stats/player-stats/passing' },
  snap_counts: { sourceId: 'nfl_official', category: 'player_stats', url: 'https://www.nfl.com/stats/player-stats/snap-counts' },
  schedules: { sourceId: 'nfl_official', category: 'schedule', url: 'https://www.nfl.com/schedules' },
  weekly_rosters: { sourceId: 'nfl_official', category: 'player_identity', url: 'https://www.nfl.com/teams/tampa-bay-buccaneers/roster' },
  depth_charts: { sourceId: 'nfl_official', category: 'player_identity', url: 'https://www.nfl.com/teams/tampa-bay-buccaneers/depth-chart' },
  injuries: { sourceId: 'nfl_official', category: 'availability', url: 'https://www.nfl.com/injuries' },
  players: { sourceId: 'espn', category: 'player_identity', url: 'https://www.espn.com/nfl/players' },
};
const sourceNames = [...Object.keys(coreSources), 'ftn_charting'];
const sourceManifest = {
  ok: true,
  sources: Object.fromEntries(Object.entries(coreSources).map(([name, source]) => [name, {
    ...source, sourceTimestamp: '2026-12-20T15:00:00.000Z',
    fetchedAt: '2026-12-20T15:00:00.000Z', contentFetched: true,
    contentSha256: 'a'.repeat(64), rows: 100, bytes: 4096,
  }]).concat([['ftn_charting', {
    sourceId: 'nflverse', category: 'defense_allowance',
    url: 'https://github.com/nflverse/nflverse-data/releases/download/ftn_charting/ftn_charting_2026.csv',
    fetchedAt: '2026-12-20T15:00:00.000Z', rows: 100, bytes: 4096,
  }]])),
};
sourceManifest.sources.injuries = {
  ...sourceManifest.sources.injuries,
  sourceTimestamp: '2026-12-20T17:15:00.000Z',
  fetchedAt: '2026-12-20T17:30:00.000Z',
  retrievedAt: '2026-12-20T17:30:00.000Z',
};
const cutoff = G.modelSourceCutoff(sourceManifest, kickoffIso);
assert.equal(cutoff.sourceAsOfKickoff, true,
  'trusted pre-kickoff core evidence permits cutoff while excluded optional charting is held');
assert.deepEqual(cutoff.postKickoffOrUnverifiedSources, []);
assert.deepEqual(cutoff.optionalUntrustedSources, ['ftn_charting']);
const staleInjuryManifest = {
  ...sourceManifest,
  sources: {
    ...sourceManifest.sources,
    injuries: {
      ...sourceManifest.sources.injuries,
      sourceTimestamp: '2026-12-20T15:00:00.000Z',
      fetchedAt: '2026-12-20T15:10:00.000Z',
      retrievedAt: '2026-12-20T15:10:00.000Z',
    },
  },
};
const staleInjuryCutoff = G.modelSourceCutoff(staleInjuryManifest, kickoffIso);
assert.equal(staleInjuryCutoff.sourceAsOfKickoff, false,
  'a pre-kickoff but stale injury feed cannot satisfy the model source cutoff');
assert.deepEqual(staleInjuryCutoff.staleSources, ['injuries']);
const lateSourceManifest = { ok: true, sources: { ...sourceManifest.sources,
  pbp: { ...sourceManifest.sources.pbp, fetchedAt: '2026-12-20T19:00:00.000Z' } } };
const lateCutoff = G.modelSourceCutoff(lateSourceManifest, kickoffIso);
assert.equal(lateCutoff.sourceAsOfKickoff, false);
assert.deepEqual(lateCutoff.postKickoffOrUnverifiedSources, ['pbp']);

const evidence = { ok: true, validated: true, source: 'NFL.com official injury report',
  url: 'https://www.nfl.com/news/injury-report-week-15',
  sourceTimestamp: '2026-12-20T15:15:00.000Z',
  fetchedAt: '2026-12-20T15:30:00.000Z', contentFetched: true,
  sourceContentSha256: 'a'.repeat(64), rows: 1200, targetWeek: 15,
  rosterSource: 'NFL.com official weekly roster',
  rosterUrl: 'https://www.nfl.com/teams/tampa-bay-buccaneers/roster',
  rosterSourceTimestamp: '2026-12-20T13:30:00.000Z',
  rosterFetchedAt: '2026-12-20T14:00:00.000Z', rosterContentFetched: true,
  rosterContentSha256: 'b'.repeat(64), rosterRows: 1800,
  targetTeams: ['TB','NO'], teamCoverage: { TB: 90, NO: 90 } };
assert.equal(G.validateRefreshEvidence(evidence, { kickoffIso, targetWeek: 15, now }).ok, true);
assert.throws(() => G.validateRefreshEvidence({
  ...evidence, url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries',
  source: 'ESPN injury feed',
}, { kickoffIso, targetWeek: 15, now }), /explicit approved fallback/i);
const espnFallback = G.validateRefreshEvidence({
  ...evidence, url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries',
  source: 'ESPN injury feed', injuryFallbackReason: 'NFL primary injury report unavailable',
  injuryUnavailablePrimarySourceId: 'nfl_official',
}, { kickoffIso, targetWeek: 15, now });
assert.equal(espnFallback.sourceRole, 'fallback');
assert.equal(espnFallback.fallbackReason, 'NFL primary injury report unavailable');
assert.equal(espnFallback.unavailablePrimarySourceId, 'nfl_official');
assert.throws(() => G.validateRefreshEvidence({
  ...evidence, url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries',
  source: 'ESPN injury feed', injuryFallbackReason: 'NFL primary injury report unavailable',
  injuryUnavailablePrimarySourceId: 'team_official',
}, { kickoffIso, targetWeek: 15, now }), /explicit approved fallback/i,
'a bulk two-team injury refresh cannot claim an unscoped team-site source was unavailable instead of the NFL primary');
assert.throws(() => G.validateRefreshEvidence(null, { kickoffIso, targetWeek: 15, now }), /not completed and validated/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, sourceTimestamp: '2026-12-20T14:00:00.000Z', fetchedAt: '2026-12-20T14:00:00.000Z' }, { kickoffIso, targetWeek: 15, now }), /stale/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, fetchedAt: '2026-12-20T18:01:00.000Z' }, { kickoffIso, targetWeek: 15, now }), /future/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, fetchedAt: kickoffIso }, { kickoffIso, targetWeek: 15, now: Date.parse('2026-12-20T18:01:00.000Z') }), /at or after kickoff/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, rows: 0 }, { kickoffIso, targetWeek: 15, now }), /no validated rows/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, sourceContentSha256: null }, { kickoffIso, targetWeek: 15, now }), /original-source content artifact/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, rosterContentSha256: null }, { kickoffIso, targetWeek: 15, now }), /original-source content artifact/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, targetWeek: 14 }, { kickoffIso, targetWeek: 15, now }), /does not identify the target game week/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, rosterRows: 0 }, { kickoffIso, targetWeek: 15, now }), /No weekly roster rows/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, teamCoverage: { TB: 90, NO: 0 } }, { kickoffIso, targetWeek: 15, now }), /no target-week rows for NO/);
assert.throws(() => G.validateRefreshEvidence({ ...evidence, rosterSourceTimestamp: '2026-12-19T00:00:00.000Z', rosterFetchedAt: '2026-12-19T00:00:00.000Z' }, { kickoffIso, targetWeek: 15, now }), /Weekly roster source is stale/);

const unknown = G.reconcileInjury({ injuriesRows: [], rosterRows: [], gsisId: 'p1', week: 15 });
assert.equal(unknown.status, 'unknown');
assert.equal(unknown.playable, null);
assert.equal(G.eligible({ injury: unknown, team: 'TB', week: 15 }).ok, false);
const rosterListedActive = G.reconcileInjury({ injuriesRows: [], rosterRows: [
  { gsis_id: 'p1', season: 2026, week: 15, status: 'Active' }
], gsisId: 'p1', week: 15 });
assert.equal(rosterListedActive.status, 'unknown',
  'weekly-roster status Active must not be confused with game-day active status');

const active = G.reconcileInjury({ injuriesRows: [], rosterRows: [
  { gsis_id: 'p1', season: 2026, week: 15, status: 'Active' }
], gsisId: 'p1', week: 15, kickoffIso });
assert.equal(active.status, 'unknown');
assert.equal(active.playable, null);
assert.equal(G.eligible({ injury: active, team: 'TB', week: 15 }).ok, false);

const out = G.reconcileInjury({ injuriesRows: [
  { gsis_id: 'p1', season: 2026, week: 15, report_status: 'Out', date_modified: '2026-12-20T15:00:00.000Z' }
], rosterRows: [], gsisId: 'p1', week: 15, kickoffIso });
assert.equal(out.status, 'out');
assert.equal(G.eligible({ injury: out, team: 'TB', week: 15 }).ok, false);
const undatedOut = G.reconcileInjury({ injuriesRows: [
  { gsis_id: 'p1', season: 2026, week: 15, report_status: 'Out' }
], rosterRows: [], gsisId: 'p1', week: 15, kickoffIso });
assert.equal(undatedOut.status, 'out', 'week-scoped nflverse injury reports are pre-kickoff even when the 2025+ export omits date_modified');
assert.equal(undatedOut.dateModified, null, 'do not fabricate a missing per-row timestamp');
assert.equal(undatedOut.timingEvidence, 'target_week_nfl_injury_report_pre_kickoff_policy');
const utcTimestampOut = G.reconcileInjury({ injuriesRows: [
  { gsis_id: 'p1', season: 2026, week: 15, report_status: 'Out', date_modified: '2026-12-20 15:00:00' }
], rosterRows: [], gsisId: 'p1', week: 15, kickoffIso });
assert.equal(utcTimestampOut.status, 'out', 'timezone-free nflverse timestamps are interpreted as UTC');
const questionable = G.reconcileInjury({ injuriesRows: [
  { gsis_id: 'p1', season: 2026, week: 15, report_status: 'Questionable', date_modified: '2026-12-20T15:00:00.000Z' }
], rosterRows: [], gsisId: 'p1', week: 15, kickoffIso });
assert.equal(questionable.status, 'questionable');
assert.equal(questionable.playable, null);
assert.equal(G.eligible({ injury: questionable, team: 'TB', week: 15 }).ok, false);
const availableDesignation = G.reconcileInjury({ injuriesRows: [{ gsis_id: 'p1', season: 2026, week: 15, report_status: 'Available', date_modified: '2026-12-20T15:00:00.000Z' }], rosterRows: [], gsisId: 'p1', week: 15, kickoffIso });
assert.equal(availableDesignation.status, 'available');
assert.equal(availableDesignation.playable, true);
const noDesignation = G.reconcileInjury({ injuriesRows: [{ gsis_id: 'p2', season: 2026, week: 15, report_status: null, date_modified: '2026-12-20T15:00:00.000Z' }], rosterRows: [], gsisId: 'p2', week: 15, kickoffIso });
assert.equal(noDesignation.status, 'available', 'a current official report row with no game designation is eligible for initial research');
assert.match(noDesignation.label, /no game designation/);
assert.equal(G.eligible({ injury: noDesignation, team: 'TB', week: 15 }).ok, true);
assert.equal(G.eligible({ injury: availableDesignation, team: 'TB', week: 15 }).ok, true);
const postKickoffOut = G.reconcileInjury({ injuriesRows: [
  { gsis_id: 'p1', season: 2026, week: 15, report_status: 'Out', date_modified: '2026-12-20T19:00:00.000Z' }
], rosterRows: [], gsisId: 'p1', week: 15, kickoffIso });
assert.equal(postKickoffOut.status, 'unknown', 'explicit post-kickoff injury timestamps must not affect pregame eligibility');
const invalidTimestampOut = G.reconcileInjury({ injuriesRows: [
  { gsis_id: 'p1', season: 2026, week: 15, report_status: 'Out', date_modified: 'not-a-date' }
], rosterRows: [], gsisId: 'p1', week: 15, kickoffIso });
assert.equal(invalidTimestampOut.status, 'unknown', 'malformed explicit timestamps are not treated as missing timestamps');

const player = { gsis_id: 'p1', full_name: 'John Smith', position: 'WR', team: 'TB' };
const studyPlayer = { position: 'WR', fullGames: [1,2,3,4,5].map(week => ({ week, team: 'TB' })) };
const audit = auditPlayer({ player, studyPlayer, injuriesRows: [], rosterRows: [], week: 15, scheduleByGame: {} });
assert.equal(audit.hardOut, false, 'unknown status is a hold, not a hard medical out');
assert.equal(audit.reviewRequired, true, 'unknown current game status must block candidacy');
assert.equal(audit.injury.status, 'unknown');

const source = { title: 'John Smith will be active for Sunday', url: 'https://www.buccaneers.com/news/john-smith-status',
  finalUrl: 'https://www.buccaneers.com/news/john-smith-status',
  sourceId: 'team_official', category: 'availability', sourceRole: 'primary', teamCode: 'TB',
  sourceTimestamp: '2026-12-20T13:55:00.000Z', publishedAt: '2026-12-20T13:55:00.000Z',
  retrievedAt: '2026-12-20T14:00:00.000Z', contentFetched: true, contentSha256: 'a'.repeat(64),
  fullText: 'John Smith of the Tampa Bay Buccaneers will be active for Sunday.' };
const adjudication = Adjudication.adjudicateSources({ audit, sources: [source], kickoffIso });
assert.equal(adjudication.availabilityConfirmed, true);
assert.equal(adjudication.cleared, true, 'explicit official pre-kickoff availability can clear unknown status');
Adjudication.applyAdjudication(audit, adjudication);
assert.equal(audit.injury.status, 'available');
assert.equal(audit.reviewRequired, false);

assert.equal(G.KICKOFF_REFRESH_LEAD_MS, 60 * 60 * 1000);
assert.equal(G.kickoffRefreshAt(kickoffIso), Date.parse(kickoffIso) - 60 * 60 * 1000);
assert.equal(G.shouldRunKickoffRefresh(kickoffIso, Date.parse(kickoffIso) - 60 * 60 * 1000), true);
assert.equal(G.shouldRunKickoffRefresh(kickoffIso, Date.parse(kickoffIso) - 61 * 60 * 1000), false);
assert.equal(G.shouldRunKickoffRefresh(kickoffIso, Date.parse(kickoffIso) + 1), false);
const searchLogStart = G.state.searchLog.length;
G.recordSearch({
  gameId: 'discovery-provenance-test', gsisId: 'player-1',
  query: 'official player availability', resultUrl: 'https://news.google.com/rss/item',
  sources: [], publishedAt: null, discoveryProvider: 'google_news_rss',
  discoveryQuery: 'site:nfl.com player availability',
  discoveredAt: '2026-12-20T14:05:00.000Z',
  discoveryPublishedAt: '2026-12-20T14:00:00.000Z',
  kickoffIso, accepted: false,
});
const discoveryLog = G.state.searchLog[searchLogStart];
assert.equal(discoveryLog.publishedAt, null,
  'Google News publication time must not be written into the publisher timestamp field');
assert.equal(discoveryLog.discoveryProvider, 'google_news_rss');
assert.equal(discoveryLog.discoveryQuery, 'site:nfl.com player availability');
assert.equal(discoveryLog.discoveredAt, '2026-12-20T14:05:00.000Z');
assert.equal(discoveryLog.discoveryPublishedAt, '2026-12-20T14:00:00.000Z');

assert.throws(() => G.kickoffRefreshAt('not-a-date'), /valid kickoff timestamp/);
console.log('PASS pregame refresh evidence, two-stage availability, and one-hour scheduling tests');
