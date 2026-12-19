'use strict';

const { normalizeNoPlayStatus } = require('./no-play-evidence');

function numberOrNull(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
    ? Number(value) : null;
}
function key(id, gameId) { return `${String(id)}|${String(gameId)}`; }

function buildMarketValueSourceAudit({ stats = [], pbp = [] } = {}) {
  const pbpGames = new Set((pbp || []).map(row => String(row.game_id || '')).filter(Boolean));
  const playsByPlayerGame = new Map();
  const add = (type, id, gameId, yards) => {
    if (!id || !gameId) return;
    const k = key(id, gameId);
    if (!playsByPlayerGame.has(k)) playsByPlayerGame.set(k, {
      rushAttempts: 0, rushYardsKnown: 0, longestRush: null, rushPlays: [],
      completions: 0, completionYardsKnown: 0, longestPass: null,
      receptions: 0, receptionYardsKnown: 0, longestReception: null,
    });
    const record = playsByPlayerGame.get(k);
    if (type === 'rush') record.rushAttempts++;
    if (type === 'pass') record.completions++;
    if (type === 'reception') record.receptions++;
    const value = numberOrNull(yards);
    if (value == null) return;
    if (type === 'rush') {
      record.rushYardsKnown++;
      record.longestRush = record.longestRush == null ? value : Math.max(record.longestRush, value);
    } else if (type === 'pass') {
      record.completionYardsKnown++;
      record.longestPass = record.longestPass == null ? value : Math.max(record.longestPass, value);
    } else {
      record.receptionYardsKnown++;
      record.longestReception = record.longestReception == null ? value : Math.max(record.longestReception, value);
    }
  };
  for (const play of pbp || []) {
    if (!play?.game_id) continue;
    const yards = play.yards_gained;
    const isKneel = Number(play.qb_kneel) === 1 || play.play_type === 'qb_kneel';
    const runner = play.runner_player_id || play.rusher_player_id || (isKneel ? play.passer_player_id : null);
    const hasRushFlag = play.rush_attempt != null && play.rush_attempt !== '';
    const isTwoPointAttempt = Number(play.two_point_attempt) === 1;
    const isRush = isKneel || (!isTwoPointAttempt
      && (hasRushFlag ? Number(play.rush_attempt) === 1 : play.play_type === 'run'));
    const noPlayStatus = normalizeNoPlayStatus(play.no_play);
    if (runner && isRush && noPlayStatus !== 1 && play.play_type !== 'no_play') {
      add('rush', runner, play.game_id, yards);
      const record = playsByPlayerGame.get(key(runner, play.game_id));
      record.rushPlays.push({
        playId: play.play_id ?? null,
        playType: play.play_type ?? null,
        rushAttempt: play.rush_attempt ?? null,
        twoPointAttempt: play.two_point_attempt ?? null,
        qbKneel: play.qb_kneel ?? null,
        noPlay: play.no_play ?? null,
        runnerPlayerId: play.runner_player_id ?? null,
        rusherPlayerId: play.rusher_player_id ?? null,
        passerPlayerId: play.passer_player_id ?? null,
        yardsGained: play.yards_gained ?? null,
      });
    }
    if (play.passer_player_id && Number(play.complete_pass) === 1) add('pass', play.passer_player_id, play.game_id, yards);
    const receiver = play.receiver_player_id || play.receiver_id;
    if (receiver && Number(play.complete_pass) === 1) add('reception', receiver, play.game_id, play.receiving_yards);
  }

  const longest = {
    longest_rush: { positions: new Set(['QB','RB','FB']), expectedField: 'rush_attempts', countField: 'rushAttempts', yardField: 'rushYardsKnown', valueField: 'longestRush' },
    longest_pass: { positions: new Set(['QB']), expectedField: 'completions', countField: 'completions', yardField: 'completionYardsKnown', valueField: 'longestPass' },
    longest_reception: { positions: new Set(['RB','FB','WR','TE']), expectedField: 'receptions', countField: 'receptions', yardField: 'receptionYardsKnown', valueField: 'longestReception' },
  };
  const playByPlay = {};
  const samples = [];
  for (const [prop, config] of Object.entries(longest)) {
    const summary = playByPlay[prop] = {
      rows: 0, reconciled: 0, countMismatch: 0, missingYardage: 0,
      missingPbpGame: 0, missingPlayerId: 0, unknownExpectedCount: 0,
      legacyPlayTypeFallbackRows: 0,
      fullyVerified: 0, unverifiedNoPlayStatus: 0,
    };
    for (const row of stats || []) {
      const position = String(row.position || '').toUpperCase();
      if (!config.positions.has(position)) continue;
      summary.rows++;
      const id = row.gsis_id || row.player_id;
      const expected = numberOrNull(row.stats?.[config.expectedField]);
      if (!id) { summary.missingPlayerId++; continue; }
      if (expected == null) { summary.unknownExpectedCount++; continue; }
      if (!pbpGames.has(String(row.game_id))) { summary.missingPbpGame++; continue; }
      const actual = playsByPlayerGame.get(key(id, row.game_id)) || {};
      const observed = Number(actual[config.countField] || 0);
      const knownYards = Number(actual[config.yardField] || 0);
      const rushNoPlayVerified = prop !== 'longest_rush'
        || (actual.rushPlays || []).every(play => normalizeNoPlayStatus(play.noPlay) != null);
      if (prop === 'longest_rush' && !rushNoPlayVerified) summary.unverifiedNoPlayStatus++;
      if (observed !== expected) {
        summary.countMismatch++;
        if (samples.length < 40) samples.push({ prop, playerId: String(id), name: row.player_name || row.player_display_name || null,
          gameId: String(row.game_id), week: Number(row.week), position, expected, observed, knownYards,
          plays: prop === 'longest_rush' ? (actual.rushPlays || []) : undefined,
          reason: 'play_count_does_not_match_box_score' });
      } else if (knownYards !== expected) {
        summary.missingYardage++;
        if (samples.length < 40) samples.push({ prop, playerId: String(id), name: row.player_name || row.player_display_name || null,
          gameId: String(row.game_id), week: Number(row.week), position, expected, observed, knownYards,
          reason: 'one_or_more_matching_plays_missing_yardage' });
      } else {
        summary.reconciled++;
        if (rushNoPlayVerified) summary.fullyVerified++;
      }
    }
  }

  const boxScore = {};
  const directMappings = [
    { prop: 'sacks', field: 'def_sacks', positions: new Set(['DL','LB','DB']) },
    { prop: 'fg_made', field: 'fg_made', positions: new Set(['K']) },
    { prop: 'fg_attempts', field: 'fg_att', positions: new Set(['K']) },
  ];
  for (const mapping of directMappings) {
    const result = boxScore[mapping.prop] = {
      rows: 0, sourceKnown: 0, normalizedKnown: 0, exactMatches: 0,
      missingSource: 0, missingNormalized: 0, mismatches: 0,
    };
    for (const row of stats || []) {
      if (!mapping.positions.has(String(row.position || '').toUpperCase())) continue;
      result.rows++;
      const sourceValue = numberOrNull(row[mapping.field]);
      const normalizedValue = numberOrNull(row.stats?.[mapping.prop]);
      if (sourceValue == null) result.missingSource++; else result.sourceKnown++;
      if (normalizedValue == null) result.missingNormalized++; else result.normalizedKnown++;
      if (sourceValue != null && normalizedValue != null) {
        if (sourceValue === normalizedValue) result.exactMatches++;
        else result.mismatches++;
      }
    }
  }
  const combined = boxScore.rush_rec_yards = {
    rows: 0, componentsKnown: 0, derivedKnown: 0, exactMatches: 0,
    missingComponents: 0, missingDerived: 0, mismatches: 0,
  };
  for (const row of stats || []) {
    if (!['QB','RB','FB'].includes(String(row.position || '').toUpperCase())) continue;
    combined.rows++;
    const rush = numberOrNull(row.stats?.rushing_yards);
    const receiving = numberOrNull(row.stats?.receiving_yards);
    const derived = numberOrNull(row.stats?.rush_rec_yards);
    if (rush == null || receiving == null) combined.missingComponents++;
    else {
      combined.componentsKnown++;
      if (derived == null) combined.missingDerived++;
      else if (derived === rush + receiving) combined.exactMatches++;
      else combined.mismatches++;
    }
    if (derived != null) combined.derivedKnown++;
  }
  const legacyRushPlayTypeFallbackRows = (pbp || []).filter(play =>
    (play.rush_attempt == null || play.rush_attempt === '') && play.play_type === 'run').length;
  if (playByPlay.longest_rush) playByPlay.longest_rush.legacyPlayTypeFallbackRows = legacyRushPlayTypeFallbackRows;
  const noPlayFieldAvailable = (pbp || []).some(play => Object.prototype.hasOwnProperty.call(play, 'no_play'));
  const rushAttemptDiagnostics = {
    totalPbpRows: (pbp || []).length,
    rowsWithRushAttemptField: (pbp || []).filter(play => play.rush_attempt != null && play.rush_attempt !== '').length,
    twoPointAttemptFieldAvailable: (pbp || []).some(play => Object.prototype.hasOwnProperty.call(play, 'two_point_attempt')),
    twoPointAttemptRows: (pbp || []).filter(play => Number(play.two_point_attempt) === 1).length,
    rushAttemptTwoPointRows: (pbp || []).filter(play => Number(play.rush_attempt) === 1 && Number(play.two_point_attempt) === 1).length,
    noPlayFieldAvailable,
    rushAttemptRowsWithUnknownNoPlayStatus: (pbp || []).filter(play =>
      Number(play.rush_attempt) === 1 && Number(play.two_point_attempt) !== 1
      && play.play_type !== 'no_play' && normalizeNoPlayStatus(play.no_play) == null).length,
    officialRushAttemptPlays: (pbp || []).filter(play => Number(play.rush_attempt) === 1
      && normalizeNoPlayStatus(play.no_play) !== 1 && play.play_type !== 'no_play'
      && Number(play.two_point_attempt) !== 1).length,
    noPlayRushAttemptRows: noPlayFieldAvailable
      ? (pbp || []).filter(play => Number(play.rush_attempt) === 1
        && Number(play.two_point_attempt) !== 1 && normalizeNoPlayStatus(play.no_play) === 1).length
      : null,
    qbKneelRows: (pbp || []).filter(play => Number(play.qb_kneel) === 1 || play.play_type === 'qb_kneel').length,
    qbKneelsWithRusherId: (pbp || []).filter(play => (Number(play.qb_kneel) === 1 || play.play_type === 'qb_kneel') && Boolean(play.rusher_player_id || play.runner_player_id)).length,
    qbKneelsWithPasserIdOnly: (pbp || []).filter(play => (Number(play.qb_kneel) === 1 || play.play_type === 'qb_kneel') && !play.rusher_player_id && !play.runner_player_id && Boolean(play.passer_player_id)).length,
    qbKneelsWithoutPlayerId: (pbp || []).filter(play => (Number(play.qb_kneel) === 1 || play.play_type === 'qb_kneel') && !play.rusher_player_id && !play.runner_player_id && !play.passer_player_id).length,
  };
  return {
    scope: 'all_2026_regular_season_player_game_rows_in_validated_source_bundle',
    rushAttemptDiagnostics,
    playByPlay,
    boxScore,
    samples,
    interpretation: 'Longest-play values are counted only when play counts reconcile exactly to official player-game attempts/completions/receptions and every matching play has known yardage. QB kneels count toward official carries and are attributed to the passer when no rusher ID exists; rows explicitly marked no_play are excluded. Two-point conversion attempts are excluded from official carries because they are tracked separately from carries; explicit rush_attempt is authoritative for other rushing plays. Rows with play_type=no_play are excluded even when the separate no_play flag is absent. If the provider omits no_play, the audit reports that independent no-play verification is unavailable and counts rush-attempt rows with unknown no-play status; it does not represent those rows as independently verified against the no_play flag. Direct box-score mappings are compared to raw source columns; rush_rec_yards is compared to its two components. Missing values are not converted to zero.',
  };
}

module.exports = { buildMarketValueSourceAudit };
