'use strict';
const assert = require('node:assert/strict');
const H = require('./historical-replay-current-scope');
const W = require('./walk-forward');
const N = require('./normalize');

const candidate = (position, prop, line = 50.5, side = 'over') => ({
  player: { position }, prop, usualNumber: line, recommendedSide: side,
  last5: [55, 60, 40, 70, 30],
  evidence: {
    over: { recent: { rate: 0.6, wilsonLower: 0.3 }, season: { rate: 0.6, wilsonLower: 0.3 } },
    under: { recent: { rate: 0.4, wilsonLower: 0.1 }, season: { rate: 0.4, wilsonLower: 0.1 } },
  },
});
const allowed = [
  candidate('QB', 'passing_yards'), candidate('QB', 'rushing_yards'),
  candidate('RB', 'rushing_yards'), candidate('RB', 'receiving_yards'),
  candidate('RB', 'longest_reception'), candidate('WR', 'receiving_yards'),
  candidate('WR', 'receptions'), candidate('WR', 'longest_reception'),
  candidate('TE', 'receiving_yards'), candidate('TE', 'receptions'),
  candidate('TE', 'longest_reception'),
];
const excluded = [
  candidate('QB', 'passing_tds'), candidate('QB', 'completions'),
  candidate('RB', 'rushing_tds'), candidate('RB', 'targets'),
  candidate('WR', 'targets'), candidate('TE', 'receiving_tds'),
  candidate('RB', 'longest_rush'), candidate('QB', 'longest_pass'),
  candidate('DL', 'sacks'), candidate('K', 'fg_made'),
];
assert.equal(H.filterActiveCandidates([...allowed, ...excluded]).length, allowed.length);
assert.deepEqual(H.filterActiveCandidates([...allowed, ...excluded]).map(x => x.prop),
  allowed.map(x => x.prop), 'only current ACTIVE_RESEARCH_PROPS_BY_POS markets are replayed');

const graded = H.gradeCandidate(candidate('WR', 'receiving_yards'), 60);
assert.equal(graded.model_recommended.status, 'hit');
assert.equal(H.gradeCandidate(candidate('WR', 'receiving_yards'), 50.5).model_recommended.status, 'push');
assert.equal(H.gradeCandidate(candidate('WR', 'receiving_yards'), null).model_recommended.status, 'missing_actual');
assert.equal(H.gradeCandidate(candidate('WR', 'receiving_yards', 50.5, 'under'), 60).model_recommended.status, 'miss');

assert.equal(H.completed({ home_score: 0, away_score: 0 }), true);
assert.equal(H.completed({ home_score: '', away_score: '' }), false);
const target = { game_id: 'target', week: 3, kickoff_iso: '2026-09-20T17:00:00.000Z' };
const prior = { game_id: 'prior', week: 2, kickoff_iso: '2026-09-13T17:00:00.000Z',
  home_score: 20, away_score: 17, game_type: 'REG' };
const sameWeek = { game_id: 'same-week', week: 3, kickoff_iso: '2026-09-20T13:00:00.000Z',
  home_score: 10, away_score: 7, game_type: 'REG' };
assert.deepEqual(Object.keys(H.historicalScheduleForTarget(target,
  { target, prior, 'same-week': sameWeek })).sort(), ['prior', 'target'],
  'same-week games remain excluded absent verified final timestamps');
assert.doesNotThrow(() => H.assertCutoff(target, target, { target, prior }, {
  targetGameId: 'target', targetKickoffIso: target.kickoff_iso,
  cutoffWeek: 2, eligibleGameIds: ['prior'],
}));
assert.throws(() => H.assertCutoff(target, target, { target, prior, sameWeek }, {
  targetGameId: 'target', targetKickoffIso: target.kickoff_iso,
  cutoffWeek: 3, eligibleGameIds: ['same-week'],
}), /ineligible game/);
assert.equal(W.gradeSide(0, 0.5, 'under').status, 'hit',
  'a zero actual is a valid numeric outcome');
assert.equal(W.gradeSide(null, 0.5, 'under').status, 'missing_actual');
const empty = H.aggregate([]);
assert.equal(empty.model_recommended.allCandidates.candidates, 0);
assert.equal(empty.model_recommended.allCandidates.hitRate, null);
assert.equal(empty.always_under.allCandidates.graded, 0);

const comparisonRows = [
  { candidateRank: 1, outcomes: { model_recommended: { status: 'hit' }, last5_majority: { status: 'miss' } } },
  { candidateRank: 1, outcomes: { model_recommended: { status: 'miss' }, last5_majority: { status: 'hit' } } },
  { candidateRank: 1, outcomes: { model_recommended: { status: 'hit' }, last5_majority: { status: 'no_valid_side_or_threshold' } } },
  { candidateRank: 1, outcomes: { model_recommended: { status: 'push' }, last5_majority: { status: 'hit' } } },
  { candidateRank: 1, outcomes: { model_recommended: { status: 'missing_actual' }, last5_majority: { status: 'missing_actual' } } },
  { candidateRank: 2, outcomes: { model_recommended: { status: 'hit' }, last5_majority: { status: 'miss' } } },
];
const matchedComparison = H.matchedMethodComparison(comparisonRows, 'model_recommended', 'last5_majority');
assert.equal(matchedComparison.candidateRecords, 5);
assert.equal(matchedComparison.matchedRecords, 2,
  'model and baseline must be compared only where both sides have a graded hit/miss');
assert.equal(matchedComparison.excludedRecords, 3);
assert.equal(matchedComparison.primary.hitRate, 0.5);
assert.equal(matchedComparison.baseline.hitRate, 0.5);
assert.equal(matchedComparison.hitRateDifference, 0);
assert.equal(matchedComparison.statusCounts.primary.push, 1);
assert.equal(H.matchedTopRankedComparisons(comparisonRows).last5_majority.matchedRecords, 2);

const participant = { gsis_id: 'p1', full_name: 'Player One', position: 'WR', team: 'SF', depth_rank: 2 };
assert.deepEqual(H.classifyGameParticipation(participant, {
  snapRows: [{ gsis_id: 'p1', offense_snaps: 22, defense_snaps: 0, st_snaps: 1 }],
  statRow: null,
}), { status: 'confirmed_participation', evidence: 'positive_snap_count', snapCount: 23 });
assert.deepEqual(H.classifyGameParticipation(participant, {
  snapRows: [], statRow: { gsis_id: 'p1', stats: { receptions: 2, receiving_yards: 18 } },
}), { status: 'confirmed_participation', evidence: 'box_score_stat_production', snapCount: null });
assert.equal(H.classifyGameParticipation(participant, {
  snapRows: [{ gsis_id: 'p1', offense_snaps: 0, defense_snaps: 0, st_snaps: 0 }], statRow: null,
}).status, 'zero_snap_record');
assert.equal(H.classifyGameParticipation(participant, { snapRows: [], statRow: null }).status,
  'no_participation_evidence');
assert.equal(H.classifyGameParticipation(participant, {
  snapRows: [], statRow: { gsis_id: 'p1', stats: { receptions: 0, receiving_yards: 0 } },
}).status, 'box_score_record_no_positive_stat');
assert.equal(H.classifyGameParticipation(participant, {
  snapRows: [{ gsis_id: 'p1', team: 'BUF', offense_snaps: 30, defense_snaps: 0, st_snaps: 0 }], statRow: null,
}).status, 'team_identity_mismatch', 'matching player IDs with the wrong team must not confirm participation');
assert.equal(H.classifyGameParticipation(participant, {
  snapRows: [], statRow: { gsis_id: 'p1', team: 'BUF', jersey_number: 10, stats: { receptions: 0 } },
}).status, 'team_identity_mismatch');
assert.equal(H.hasRecordedBoxScoreProduction({ gsis_id: 'p1', jersey_number: 10, stats: { receptions: 0 } }), false,
  'numeric metadata must not be mistaken for box-score production');
const participation = H.auditGameParticipation([
  participant, { ...participant, gsis_id: 'p2', depth_rank: 1 },
], { game: [
  { gsis_id: 'p1', offense_snaps: 30, defense_snaps: 0, st_snaps: 0 },
] }, [{ gsis_id: 'p2', stats: { receptions: 1, receiving_yards: 5 } }]);
assert.equal(participation.summary.rosteredPlayers, 2);
assert.equal(participation.summary.confirmedParticipants, 2);
assert.equal(participation.summary.depthChartRank1, 1);
assert.equal(participation.summary.depthChartRank2, 1);
assert.equal(participation.summary.participantDepthRankUnknown, 0);
assert.equal(participation.summary.snapRowsWithPlayerId, 1);
assert.equal(participation.summary.boxScoreRowsWithPlayerId, 1);

const depthAudit = H.auditDepthChartLinkage([
  { gsis_id: 'p1', position: 'WR', team: 'SF', full_name: 'Player One' },
  { gsis_id: 'p2', position: 'TE', team: 'SF', full_name: 'Player Two' },
], [
  { player_gsis_id: 'p1', pos_abb: 'WR', pos_rank: 1, team: 'SF', week: 1 },
  { player_gsis_id: 'p2', pos_abb: 'RB', pos_rank: 2, team: 'SF', week: 1 },
]);
assert.equal(depthAudit.join.exactPlayerIdAndPositionMatches, 1);
assert.equal(depthAudit.join.exactMatchesWithNumericRank, 1);
assert.equal(depthAudit.join.playerIdFoundButPositionMismatch, 1);
assert.equal(depthAudit.join.playerIdNotFound, 0);
assert.ok(depthAudit.depthCharts.fields.includes('pos_rank'));
const timestampedRoster = N.normalizeRosters({
  rosters: [{ gsis_id: 'p1', position: 'WR', team: 'AAA', week: 1 }],
  depthCharts: [
    { gsis_id: 'p1', pos_abb: 'WR', pos_rank: 2, team: 'AAA', dt: '2026-09-01T12:00:00Z' },
    { gsis_id: 'p1', pos_abb: 'WR', pos_rank: 1, team: 'AAA', dt: '2026-09-10T12:00:00Z' },
    { gsis_id: 'p1', pos_abb: 'WR', pos_rank: 3, team: 'BBB', dt: '2026-09-11T12:00:00Z' },
    { gsis_id: 'p1', pos_abb: 'WR', pos_rank: 4, team: 'AAA', dt: '2026-09-15T12:00:00Z' },
  ],
  kickoffIso: '2026-09-13T17:00:00Z',
});
assert.equal(timestampedRoster[0].depth_rank, 1,
  'use the latest same-team depth-chart timestamp before kickoff, excluding later snapshots and other teams');

const perGameDepthRanks = N.normalizeRostersForGames({
  rosters: [{ gsis_id: 'p1', position: 'WR', team: 'AAA', week: 1 }],
  depthCharts: [
    { gsis_id: 'p1', pos_abb: 'WR', pos_rank: 1, team: 'AAA', dt: '2026-09-01T12:00:00Z' },
    { gsis_id: 'p1', pos_abb: 'WR', pos_rank: 2, team: 'AAA', dt: '2026-09-14T15:00:00Z' },
    { gsis_id: 'p1', pos_abb: 'WR', pos_rank: 5, team: 'BBB', dt: '2026-09-12T12:00:00Z' },
  ],
  schedules: [
    { game_id: 'early', week: 1, home_team: 'AAA', away_team: 'BBB', kickoff_iso: '2026-09-13T17:00:00Z' },
    { game_id: 'late', week: 1, home_team: 'AAA', away_team: 'BBB', kickoff_iso: '2026-09-15T17:00:00Z' },
  ],
});
assert.equal(perGameDepthRanks.early[0].depth_rank, 1,
  'an earlier kickoff must not borrow a later timestamped depth chart');
assert.equal(perGameDepthRanks.late[0].depth_rank, 2,
  'a later kickoff may use the newer same-team timestamped depth chart');

const sourceBundle = {
  weekly_rosters: [
    { gsis_id: 'p1', position: 'WR', team: 'AAA', week: 1, full_name: 'Player One' },
    { gsis_id: 'p2', position: 'TE', team: 'AAA', week: 15 },
  ],
  depth_charts: [
    { gsis_id: 'p1', pos_abb: 'WR', pos_rank: 2, team: 'AAA', dt: '2026-09-01T12:00:00Z' },
    { gsis_id: 'p1', pos_abb: 'WR', pos_rank: 1, team: 'AAA', dt: '2026-09-20T18:00:00Z' },
    { gsis_id: 'p2', pos_abb: 'TE', pos_rank: 1, team: 'AAA', dt: '2026-12-01T12:00:00Z' },
  ],
  schedules: [
    { game_id: 'g1', season: 2026, week: 1, game_type: 'REG', gameday: '2026-09-13', gametime: '13:00',
      home_team: 'AAA', away_team: 'BBB' },
  ],
};
const bundledDepthAudit = H.buildDepthChartLinkageAudit(sourceBundle);
assert.equal(bundledDepthAudit.weeklyRoster.rows, 1, 'only in-scope 2026 weekly roster rows enter the audit');
assert.equal(bundledDepthAudit.depthCharts.rows, 3, 'the complete timestamped 2026 depth-chart history is profiled');
assert.equal(bundledDepthAudit.join.gamesAudited, 1);
assert.equal(bundledDepthAudit.join.timestampedSnapshotsSelected, 1,
  'only the latest chart snapshot at or before kickoff is selected');
assert.equal(bundledDepthAudit.join.exactPlayerIdAndPositionMatches, 1,
  'the game-specific pre-kickoff snapshot joins to the roster by player ID, position, and team');
assert.equal(bundledDepthAudit.join.exactMatchesWithNumericRank, 1);
assert.ok(bundledDepthAudit.join.mismatchByDepthPosition);
assert.ok(bundledDepthAudit.join.mismatchByRosterDepthPosition);
assert.ok(bundledDepthAudit.join.mismatchByRosterNgsPosition);
assert.ok(bundledDepthAudit.join.missingReasonCounts,
  'source-level missing-ID classifications must survive final report aggregation');
assert.ok(Array.isArray(bundledDepthAudit.join.unmatchedExamples));

assert.throws(() => H.buildDepthChartLinkageAudit({ weekly_rosters: [] }), /requires raw weekly_rosters, depth_charts, and schedules/);

const marketAudit = H.buildMarketCoverageAudit({
  players: [
    { gsis_id: 'qb1', full_name: 'QB One', team: 'AAA', position: 'QB', bettingRole: 'starting_quarterback' },
    { gsis_id: 'rb1', full_name: 'RB One', team: 'AAA', position: 'RB' },
    { gsis_id: 'dl1', full_name: 'DL One', team: 'BBB', position: 'DL', bettingRole: 'defensive_sack_market_watch' },
    { gsis_id: 'k1', full_name: 'K One', team: 'BBB', position: 'K', bettingRole: 'starting_kicker_market_watch' },
  ],
  studyPlayers: {
    qb1: { fullGames: [{}, {}, {}, {}, {}], tendencies: {
      passing_yards: { n: 5, last5N: 5, last5AppearanceN: 5, last5Complete: true },
      longest_pass: { n: 3, last5N: 3, last5AppearanceN: 5, last5Complete: false },
      passing_tds: { n: 1, last5N: 1, last5AppearanceN: 5, last5Complete: false },
    } },
    rb1: { fullGames: [{}, {}, {}, {}], tendencies: {
      rushing_yards: { n: 4, last5N: 4, last5AppearanceN: 4, last5Complete: false },
      rush_rec_yards: { n: 3, last5N: 3, last5AppearanceN: 4, last5Complete: false },
      longest_reception: { n: 2, last5N: 2, last5AppearanceN: 4, last5Complete: false },
    } },
    dl1: { fullGames: [{}, {}, {}, {}], tendencies: {
      sacks: { n: 4, last5N: 4, last5AppearanceN: 4, last5Complete: false },
    } },
    k1: { fullGames: [{}, {}, {}], tendencies: {
      fg_made: { n: 2, last5N: 2, last5AppearanceN: 3, last5Complete: false },
    } },
  },
});
assert.equal(marketAudit.researchPlayerGameEntries, 4);
assert.equal(marketAudit.players.length, 4);
assert.equal(marketAudit.byPosition.QB.passing_yards.withFourUsableAppearances, 1);
assert.equal(marketAudit.byPosition.QB.longest_pass.withFourUsableAppearances, 0,
  'a longest-play market with only three verified observations must not pass the four-observation gate');
assert.equal(marketAudit.byPosition.RB.rush_rec_yards.withAnyHistory, 1);
assert.equal(marketAudit.byPosition.RB.longest_reception.withFourUsableAppearances, 0);
assert.equal(marketAudit.byPosition.DL.sacks.withFourUsableAppearances, 1);
assert.equal(marketAudit.byPosition.K.fg_made.withAnyHistory, 1);
assert.equal(marketAudit.byPosition.K.fg_attempts.withAnyHistory, 0,
  'a missing kicker market remains explicitly unavailable rather than being assumed zero');
assert.equal(marketAudit.players[0].markets.longest_pass.source, 'play_by_play_reconciled');
assert.equal(marketAudit.players[1].markets.rush_rec_yards.source,
  'derived_from_player_game_rushing_and_receiving_yards');
assert.equal(marketAudit.players[2].markets.sacks.source, 'nflverse_player_game_stats');
const aggregatedMarketAudit = H.aggregateMarketCoverageAudits([marketAudit, marketAudit]);
assert.equal(aggregatedMarketAudit.researchPlayerGameEntries, 8);
assert.equal(aggregatedMarketAudit.byPosition.QB.passing_yards.playerGameEntries, 2,
  'global totals count each target-game player entry separately, not unique people');
assert.equal(aggregatedMarketAudit.byPosition.QB.passing_yards.totalUsableObservations, 10);
assert.equal(H.MARKET_AUDIT_PROPS_BY_POS.QB.includes('completions'), true);
assert.equal(H.MARKET_AUDIT_PROPS_BY_POS.RB.includes('longest_rush'), true);
assert.equal(H.MARKET_AUDIT_PROPS_BY_POS.DL[0], 'sacks');
assert.equal(H.marketDataSource('longest_reception'), 'play_by_play_reconciled');

console.log('PASS current-scope retrospective replay: market allowlist, grading, cutoff, missing/zero and empty coverage');


const groupedDepthAudit = H.auditDepthChartLinkage([
  { gsis_id: 'ol-1', position: 'OL', team: 'AAA', full_name: 'Guard One' },
  { gsis_id: 'dl-1', position: 'DL', team: 'AAA', full_name: 'End One' },
  { gsis_id: 'lb-1', position: 'LB', team: 'AAA', full_name: 'Linebacker One' },
  { gsis_id: 'lb-2', position: 'LB', team: 'AAA', full_name: 'Inside Linebacker' },
  { gsis_id: 'db-1', position: 'DB', team: 'AAA', full_name: 'Corner One' },
  { gsis_id: 'db-2', position: 'DB', team: 'AAA', full_name: 'Corner Two' },
  { gsis_id: 'k-1', position: 'K', team: 'AAA', full_name: 'Kicker One' },
], [
  { gsis_id: 'ol-1', pos_abb: 'LG', pos_rank: 2, team: 'AAA' },
  { gsis_id: 'dl-1', pos_abb: 'LDE', pos_rank: 1, team: 'AAA' },
  { gsis_id: 'lb-1', pos_abb: 'WLB', pos_rank: 1, team: 'AAA' },
  { gsis_id: 'lb-2', pos_abb: 'RILB', pos_rank: 2, team: 'AAA' },
  { gsis_id: 'db-1', pos_abb: 'LCB', pos_rank: 1, team: 'AAA' },
  { gsis_id: 'db-2', pos_abb: 'RCB', pos_rank: 2, team: 'AAA' },
  { gsis_id: 'k-1', pos_abb: 'PK', pos_rank: 1, team: 'AAA' },
]);
assert.equal(groupedDepthAudit.join.exactPlayerIdAndPositionMatches, 7,
  'broad weekly roster positions should match equivalent slot-level depth-chart positions');
assert.equal(groupedDepthAudit.join.exactMatchesWithNumericRank, 7);
assert.equal(groupedDepthAudit.join.playerIdFoundButPositionMismatch, 0);
const missingSourceAudit = H.auditDepthChartLinkage([
  { gsis_id: 'late-1', espn_id: '101', position: 'WR', team: 'AAA', full_name: 'Late Listed Player' },
  { gsis_id: 'espn-1', espn_id: '202', position: 'TE', team: 'AAA', full_name: 'ESPN Crosswalk Player' },
  { gsis_id: 'absent-1', espn_id: '303', position: 'RB', team: 'AAA', full_name: 'Unlisted Player' },
], [], [
  { gsis_id: 'late-1', espn_id: '101', pos_abb: 'WR', pos_rank: 1, team: 'AAA', dt: '2026-09-14T18:00:00Z' },
  { gsis_id: 'espn-other', espn_id: '202', pos_abb: 'TE', pos_rank: 2, team: 'AAA', dt: '2026-09-10T18:00:00Z' },
], '2026-09-14T17:00:00Z');
assert.equal(missingSourceAudit.join.missingReasonCounts.same_team_id_only_after_kickoff, 1);
assert.equal(missingSourceAudit.join.missingReasonCounts.espn_id_same_team_but_gsis_id_absent, 1);
assert.equal(missingSourceAudit.join.missingReasonCounts.no_same_team_gsis_or_espn_match_in_source, 1);
assert.equal(missingSourceAudit.join.playerIdNotFound, 3,
  'crosswalk and post-kickoff diagnostics must not relax the strict pregame GSIS join');
assert.equal(missingSourceAudit.join.unmatchedExamples.length, 3);

const watchAudit = H.auditMarketWatchlist([
  { gsis_id: 'dl1', full_name: 'Defender One', team: 'AAA', position: 'DL', depth_rank: 2,
    bettingRole: 'defensive_sack_market_watch', bettingRoleEvidence: 'positive_defensive_snaps_in_prior_five_appearances',
    priorDefensiveSnaps: 144 },
  { gsis_id: 'k1', full_name: 'Kicker One', team: 'CCC', position: 'K', depth_rank: 1,
    bettingRole: 'starting_kicker_market_watch', bettingRoleEvidence: 'pregame_depth_chart_rank_1' },
], { homeTeam: 'AAA', awayTeam: 'BBB',
  availabilityForPlayer: player => ({ status: player.gsis_id === 'dl1' ? 'available' : 'out' }) });
assert.equal(watchAudit.length, 2, 'watchlist audit retains every defensive and kicker entry');
assert.equal(watchAudit[0].teamBelongsToMatchup, true);
assert.equal(watchAudit[0].priorDefensiveSnaps, 144);
assert.equal(watchAudit[0].pregameAvailabilityStatus, 'available');
assert.equal(watchAudit[0].marketStatus, 'not_verified_requires_sportsbook_listing');
assert.equal(watchAudit[1].teamBelongsToMatchup, false,
  'players assigned to teams outside the matchup must be explicitly flagged');
assert.equal(watchAudit[1].pregameAvailabilityStatus, 'out');
assert.equal(watchAudit[1].marketStatus, 'not_verified_requires_sportsbook_listing');

console.log('PASS depth-chart position group equivalence and complete market-watchlist audit');
