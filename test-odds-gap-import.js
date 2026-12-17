'use strict';

const assert = require('node:assert/strict');
const { normalizeOddsGapSample, MARKET_MAP, closeResult } = require('./odds-gap-import');

const base = {
  meta: {
    columns: ['league','game_date','game_id','player','player_id','team','opponent','market',
      'first_seen_line','close_line','actual','result'],
    window: { start: '2026-10-19', end: '2026-10-25', tier: 'free', note: 'Free sample' },
  },
  rows: [
    { league:'nfl',game_date:'2026-10-25',game_id:'game-a',player:'Example WR',player_id:'nfl:example-wr',
      team:'Home Team',opponent:'Away Team',market:'player_reception_longest',first_seen_line:12.5,
      first_seen_price:-110,close_line:14.5,close_price:-114,best_close_price:-110,best_close_book:'draftkings',
      actual:23,result:'over',margin:8.5,week:7,venue:'home' },
    { league:'nfl',game_date:'2026-10-25',game_id:'game-a',player:'Example QB',player_id:'nfl:example-qb',
      team:'Home Team',opponent:'Away Team',market:'player_pass_yds',first_seen_line:245.5,
      close_line:250.5,actual:250.5,result:'push',margin:0 },
    { league:'nfl',game_date:'2026-10-25',game_id:'game-a',player:'Example LB',player_id:'nfl:example-lb',
      team:'Away Team',opponent:'Home Team',market:'player_tackles_assists',first_seen_line:5.5,
      close_line:6.5,actual:4,result:'under',margin:-2.5 },
    { league:'nfl',game_date:'2026-10-25',game_id:'game-a',player:'Example TE',player_id:'nfl:example-te',
      team:'Home Team',opponent:'Away Team',market:'player_receptions',first_seen_line:3.5,
      close_line:null,actual:null,result:'void',void_reason:'no graded stat' },
  ],
};

const out = normalizeOddsGapSample(base);
assert.equal(out.rowCount, 4);
assert.equal(out.supportedMarketCount, 3);
assert.equal(out.unsupportedMarketCount, 1);
assert.equal(out.records[0].prop, 'longest_reception');
assert.equal(out.records[0].closingLine, 14.5);
assert.equal(out.records[0].bestClosingBook, 'draftkings');
assert.equal(out.records[0].playerIdentityStatus, 'external_feed_id_only_gsis_unresolved');
assert.equal(out.records[0].gsisId, null, 'feed-specific player IDs must not be misrepresented as GSIS IDs');
assert.equal(out.records[0].resultConsistency, 'verified');
assert.equal(out.records[0].candidateEligibility, 'not_evaluated_import_only');
assert.equal(out.records[1].prop, 'passing_yards');
assert.equal(out.records[1].sourceResult, 'push');
assert.equal(out.records[2].prop, null, 'out-of-scope markets are retained but not mapped into the model');
assert.equal(out.records[2].marketSupport, 'unmapped_external_market');
assert.equal(out.records[2].candidateEligibility, 'not_evaluated_import_only');
assert.equal(out.records[3].sourceResult, 'void');
assert.equal(out.records[3].actualStat, null, 'void/missing actuals remain null, never zero');
assert.equal(out.records[3].voidReason, 'no graded stat');
assert.equal(closeResult(0, 0), 'push');
assert.equal(closeResult(0, 0.5), 'under');
assert.equal(closeResult(null, 0.5), null);

assert.throws(() => normalizeOddsGapSample({ ...base, meta: { ...base.meta,
  window: { start:'2026-10-19', end:'2026-10-25', tier:'paid' } } }), /only the documented/);
assert.throws(() => normalizeOddsGapSample({ ...base, rows: [{ ...base.rows[0], result:'under' }] }), /result mismatch/);
assert.throws(() => normalizeOddsGapSample({ ...base, rows: [{ ...base.rows[0], league:'nba' }] }), /Unexpected league/);
assert.throws(() => normalizeOddsGapSample({ ...base, rows: [{ ...base.rows[0], player_id:null }] }), /Missing player_id/);
assert.equal(MARKET_MAP.player_pass_yds, 'passing_yards');
assert.equal(MARKET_MAP.player_reception_longest, 'longest_reception');
assert.equal(MARKET_MAP.player_sacks, 'sacks');
assert.equal(MARKET_MAP.player_tackles_assists, undefined);

console.log('PASS Odds Gap free-sample schema, market mapping, identity, void, and closing-line grading tests');
