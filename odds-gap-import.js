'use strict';

const SAMPLE_START = '2026-10-19';
const SAMPLE_END = '2026-10-25';
const SOURCE = 'theoddsgap';
const MARKET_MAP = Object.freeze({
  player_pass_yds: 'passing_yards',
  player_pass_tds: 'passing_tds',
  player_pass_completions: 'completions',
  player_pass_attempts: 'attempts',
  player_pass_interceptions: 'interceptions',
  player_pass_rush_yds: 'pass_rush_yards',
  player_rush_yds: 'rushing_yards',
  player_rush_attempts: 'rush_attempts',
  player_rush_longest: 'longest_rush',
  player_rush_reception_yds: 'rush_rec_yards',
  player_reception_yds: 'receiving_yards',
  player_receptions: 'receptions',
  player_reception_longest: 'longest_reception',
  player_pass_longest_completion: 'longest_pass',
  player_sacks: 'sacks',
});

const REQUIRED_COLUMNS = [
  'league', 'game_date', 'game_id', 'player', 'player_id', 'team',
  'opponent', 'market', 'first_seen_line', 'close_line', 'actual', 'result',
];

function numericOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function closeResult(actual, line) {
  if (actual === null || line === null) return null;
  if (actual === line) return 'push';
  return actual > line ? 'over' : 'under';
}

function validateSampleEnvelope(payload) {
  const meta = payload?.meta;
  const window = meta?.window;
  if (!meta || !Array.isArray(meta.columns) || !Array.isArray(payload.rows)) {
    throw new Error('Odds Gap response is missing the documented meta.columns or rows envelope');
  }
  const missing = REQUIRED_COLUMNS.filter(column => !meta.columns.includes(column));
  if (missing.length) throw new Error(`Odds Gap response is missing required columns: ${missing.join(', ')}`);
  if (window?.tier !== 'free' || window?.start !== SAMPLE_START || window?.end !== SAMPLE_END) {
    throw new Error('Refusing non-free or unexpected date-window data; only the documented October 19–25, 2026 sample is allowed');
  }
  return {
    source: SOURCE,
    sourceWindow: { start: SAMPLE_START, end: SAMPLE_END, tier: 'free' },
    sourceNote: String(window.note || ''),
    attribution: 'The Odds Gap',
    license: 'CC BY-NC 4.0 (sample dataset attribution)',
  };
}

function normalizeOddsGapSample(payload) {
  const sourceMetadata = validateSampleEnvelope(payload);
  const records = payload.rows.map((row, index) => {
    if (String(row.league || '').toLowerCase() !== 'nfl') {
      throw new Error(`Unexpected league on Odds Gap row ${index}`);
    }
    for (const field of ['game_date', 'game_id', 'player', 'player_id', 'team', 'opponent', 'market']) {
      if (row[field] == null || String(row[field]).trim() === '') {
        throw new Error(`Missing ${field} on Odds Gap row ${index}`);
      }
    }
    const mappedProp = MARKET_MAP[row.market] || null;
    const actual = numericOrNull(row.actual);
    const closingLine = numericOrNull(row.close_line);
    const sourceResult = String(row.result || '').toLowerCase();
    if (!['over', 'under', 'push', 'void'].includes(sourceResult)) {
      throw new Error(`Unknown result "${sourceResult}" on Odds Gap row ${index}`);
    }
    const recomputed = closeResult(actual, closingLine);
    const graded = ['over', 'under', 'push'].includes(sourceResult);
    if (graded && recomputed !== sourceResult) {
      throw new Error(`Closing-line result mismatch on Odds Gap row ${index}: source=${sourceResult}, recomputed=${recomputed}`);
    }
    if (graded && (actual === null || closingLine === null)) {
      throw new Error(`Graded Odds Gap row ${index} is missing its actual or closing line`);
    }

    return {
      source: SOURCE,
      sourceGameId: String(row.game_id),
      sourcePlayerId: String(row.player_id),
      playerIdentityStatus: 'external_feed_id_only_gsis_unresolved',
      gsisId: null,
      gameDate: String(row.game_date),
      season: row.season ?? null,
      week: numericOrNull(row.week),
      playerName: String(row.player),
      team: String(row.team),
      opponent: String(row.opponent),
      venue: row.venue ?? null,
      externalMarket: String(row.market),
      prop: mappedProp,
      marketSupport: mappedProp ? 'mapped_internal_stat_key' : 'unmapped_external_market',
      candidateEligibility: 'not_evaluated_import_only',
      positionEligibility: 'unverified_source_does_not_supply_position',
      firstSeenLine: numericOrNull(row.first_seen_line),
      firstSeenPriceAmerican: numericOrNull(row.first_seen_price),
      closingLine,
      closingPriceAmerican: numericOrNull(row.close_price),
      bestClosingPriceAmerican: numericOrNull(row.best_close_price),
      bestClosingBook: row.best_close_book ?? null,
      actualStat: actual,
      sourceResult,
      recomputedClosingResult: recomputed,
      resultBasis: 'closing_line',
      resultConsistency: graded ? 'verified' : 'void_preserved',
      voidReason: row.void_reason ?? null,
      margin: numericOrNull(row.margin),
      gameContext: {
        primetime: row.primetime ?? null,
        divisionGame: row.division_game ?? null,
        conferenceGame: row.conference_game ?? null,
        restDays: numericOrNull(row.rest_days),
        favoriteUnderdog: row.fav_dog ?? null,
        openingSpread: numericOrNull(row.open_spread),
        closingSpread: numericOrNull(row.close_spread),
        openingTotal: numericOrNull(row.open_total),
        closingTotal: numericOrNull(row.close_total),
        openingKind: row.open_kind ?? null,
      },
    };
  });

  return {
    schemaVersion: 1,
    ...sourceMetadata,
    rowCount: records.length,
    supportedMarketCount: records.filter(row => row.prop).length,
    unsupportedMarketCount: records.filter(row => !row.prop).length,
    records,
    notes: [
      'This is a one-week free historical sample, not a complete season market archive.',
      'The source player_id is feed-specific and is not a GSIS ID; no name-based identity join is performed.',
      'Market mapping does not establish position eligibility or sportsbook availability for any other date.',
      'Closing-line outcomes are independently recomputed and must match the source label; voids remain void.',
      'American prices and book names are preserved exactly as supplied; no book is inferred.',
      'Unmapped markets are retained for audit but are not treated as model-supported props.',
    ],
  };
}

async function importFreeSample({ fetchImpl = globalThis.fetch, outputPath = 'data/odds-gap-sample.json' } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('A Fetch-compatible implementation is required');
  const url = 'https://theoddsgap.com/api/prop-summary.json?league=nfl';
  const response = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Odds Gap sample request failed: HTTP ${response.status}`);
  if (response.headers?.get && response.headers.get('X-Data-Sample') !== '1') {
    throw new Error('Odds Gap response did not confirm X-Data-Sample: 1; refusing to import an unverified access tier');
  }
  const payload = await response.json();
  const normalized = normalizeOddsGapSample(payload);
  const fs = require('node:fs/promises');
  const path = require('node:path');
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, JSON.stringify(normalized, null, 2) + '\n');
  return { outputPath, rowCount: normalized.rowCount, supportedMarketCount: normalized.supportedMarketCount,
    unsupportedMarketCount: normalized.unsupportedMarketCount, sourceWindow: normalized.sourceWindow };
}

module.exports = { SAMPLE_START, SAMPLE_END, MARKET_MAP, normalizeOddsGapSample, validateSampleEnvelope, importFreeSample, closeResult };

if (require.main === module) {
  importFreeSample().then(summary => {
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  }).catch(error => {
    process.stderr.write(`Odds Gap sample import failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
