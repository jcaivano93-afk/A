'use strict';
const fs = require('fs');
const path = require('path');
const { normalizeStats, normalizePbp, normalizeSnaps, normalizeSchedules } = require('./normalize');
const { buildStudy, selectPregameGames } = require('./study');

const DATA = path.join(__dirname, 'data');
function read(name) { return JSON.parse(fs.readFileSync(path.join(DATA, name + '.json'), 'utf8')); }
function completed(game) {
  return game.home_score != null && game.home_score !== '' && game.away_score != null && game.away_score !== '';
}
function add(map, key, value) { if (!map.has(key)) map.set(key, value); }

const rawStats = read('stats_player');
const rawPbp = read('pbp');
const rawSnaps = read('snap_counts');
const rawPlayers = read('players');
const rawSchedules = read('schedules');
const verifiedLateralAdjustments = new Map(read('verified-multiple-lateral-reconciliations-2026').map(row => [`${row.player_id}|${row.game_id}`, row]));
const stats = normalizeStats(rawStats).filter(r => String(r.season_type || 'REG').toUpperCase() === 'REG');
const pbp = normalizePbp(rawPbp).filter(r => String(r.season_type || 'REG').toUpperCase() === 'REG');
const snaps = normalizeSnaps(rawSnaps, rawPlayers);
const schedules = normalizeSchedules(rawSchedules).filter(g => String(g.season_type || 'REG').toUpperCase() === 'REG');
const scheduleByGame = Object.fromEntries(schedules.map(g => [g.game_id, g]));
const snapsByGame = {};
for (const row of snaps) if (row.game_id) (snapsByGame[row.game_id] ||= []).push(row);
const snapIdentityStatusCounts = {};
for (const row of snaps) {
  const status = row.identity_match_status || 'unclassified';
  snapIdentityStatusCounts[status] = (snapIdentityStatusCounts[status] || 0) + 1;
}
const snapIdentityMatched = snaps.filter(row => Boolean(row.gsis_id)).length;
const snapIdentityAudit = {
  total: snaps.length, matched: snapIdentityMatched, unmatched: snaps.length - snapIdentityMatched,
  matchRate: snaps.length ? +(snapIdentityMatched / snaps.length).toFixed(4) : null,
  byStatus: snapIdentityStatusCounts,
};
const completedGames = schedules.filter(completed);
const cutoffWeek = completedGames.reduce((max, g) => Math.max(max, Number(g.week) || 0), 0);
if (!stats.length || !pbp.length || !completedGames.length || !cutoffWeek) throw new Error('Insufficient normalized 2026 regular-season data to audit.');

const cutoffAudit = {
  targetGamesChecked: 0, targetGamesMissingKickoff: [],
  eligibleGameLinks: 0, sameWeekPriorGamesIncluded: 0, sameWeekLaterGamesExcluded: 0,
  violations: [],
};
for (const targetGame of schedules) {
  let selected;
  try {
    selected = selectPregameGames({ targetGame, scheduleByGame });
  } catch (error) {
    cutoffAudit.targetGamesMissingKickoff.push({ game_id: targetGame.game_id, week: targetGame.week, reason: error.message });
    continue;
  }
  cutoffAudit.targetGamesChecked++;
  const eligible = new Set(selected.eligibleGameIds);
  cutoffAudit.eligibleGameLinks += eligible.size;
  for (const prior of selected.eligibleGames) {
    const priorKickoff = Date.parse(prior.kickoff_iso || '');
    const targetKickoff = Date.parse(targetGame.kickoff_iso || '');
    if (String(prior.game_id) === String(targetGame.game_id)
      || String(prior.season_type || prior.game_type || '').toUpperCase() !== 'REG'
      || !Number.isFinite(priorKickoff) || priorKickoff >= targetKickoff || !completed(prior)
      || Number(prior.week) > selected.cutoffWeek) {
      cutoffAudit.violations.push({ target: targetGame.game_id, included: prior.game_id, reason: 'ineligible_game_included' });
    }
  }
  for (const candidate of schedules) {
    if (String(candidate.game_id) === String(targetGame.game_id) || Number(candidate.week) !== Number(targetGame.week)) continue;
    const candidateKickoff = Date.parse(candidate.kickoff_iso || '');
    if (!Number.isFinite(candidateKickoff)) continue;
    if (candidateKickoff >= Date.parse(targetGame.kickoff_iso)) {
      if (eligible.has(String(candidate.game_id))) cutoffAudit.violations.push({
        target: targetGame.game_id, included: candidate.game_id, reason: 'same_week_game_at_or_after_target_kickoff',
      });
      else cutoffAudit.sameWeekLaterGamesExcluded++;
    } else if (!selected.holdoutApplied && completed(candidate)) {
      if (!eligible.has(String(candidate.game_id))) cutoffAudit.violations.push({
        target: targetGame.game_id, omitted: candidate.game_id, reason: 'completed_same_week_prior_game_omitted',
      });
      else cutoffAudit.sameWeekPriorGamesIncluded++;
    }
  }
}
const study = buildStudy({ stats, snapsByGame, scheduleByGame, currentWeek: cutoffWeek, cutoffWeek, pbp });
const defense = [];
const incompleteDefenseRows = [];
let defenseMissingRows = 0, defenseMetricRows = 0, incompleteLast5 = 0;
for (const [position, metrics] of Object.entries(study.defenseRanks || {})) {
  for (const [metric, teams] of Object.entries(metrics)) {
    for (const [team, row] of Object.entries(teams)) {
      defenseMetricRows++;
      if (!row.last5Complete) {
        incompleteLast5++;
        incompleteDefenseRows.push({
          position, metric, team,
          last5N: row.last5N, last5ScheduledN: row.last5ScheduledN,
          seasonN: row.n, seasonScheduledN: row.seasonScheduledN,
          missingLast5Games: (row.gameLog || []).filter(g => g.allowed == null)
            .map(g => ({ game_id: g.game_id, week: g.week, opponent: g.opponent, dataStatus: g.dataStatus })),
          missingTeamGameRows: row.missingGames || [],
        });
      }
      if (row.missingGames?.length) defenseMissingRows += row.missingGames.length;
      if (position === 'RB' && metric === 'rushing_yards') defense.push({
        team, last5Allowed: row.last5Allowed, last5N: row.last5N,
        last5ScheduledN: row.last5ScheduledN, last5Complete: row.last5Complete,
        seasonN: row.n, seasonScheduledN: row.seasonScheduledN,
        missingGames: row.missingGames?.map(g => ({ week: g.week, opponent: g.opponent })) || []
      });
    }
  }
}

const catchCounts = new Map(), longest = new Map();
const receiverYardsTotals = new Map(), receiverYardsKnownCounts = new Map();
const lateralYardsTotals = new Map(), lateralYardsMissingCounts = new Map();
for (const play of pbp) {
  if (Number(play.complete_pass) !== 1 || !play.receiver_player_id || !play.game_id) continue;
  const key = `${play.receiver_player_id}|${play.game_id}`;
  catchCounts.set(key, (catchCounts.get(key) || 0) + 1);
  if (play.receiving_yards != null && play.receiving_yards !== '') {
    const yards = Number(play.receiving_yards);
    if (Number.isFinite(yards)) {
      receiverYardsTotals.set(key, (receiverYardsTotals.get(key) || 0) + yards);
      receiverYardsKnownCounts.set(key, (receiverYardsKnownCounts.get(key) || 0) + 1);
      longest.set(key, Math.max(longest.has(key) ? longest.get(key) : -Infinity, yards));
    }
  }
  const lateralId = play.lateral_receiver_player_id;
  if (lateralId) {
    const lateralKey = `${lateralId}|${play.game_id}`;
    if (play.lateral_receiving_yards == null || play.lateral_receiving_yards === '') {
      lateralYardsMissingCounts.set(lateralKey, (lateralYardsMissingCounts.get(lateralKey) || 0) + 1);
    } else {
      const lateralYards = Number(play.lateral_receiving_yards);
      if (Number.isFinite(lateralYards)) lateralYardsTotals.set(lateralKey, (lateralYardsTotals.get(lateralKey) || 0) + lateralYards);
      else lateralYardsMissingCounts.set(lateralKey, (lateralYardsMissingCounts.get(lateralKey) || 0) + 1);
    }
  }
}
let receptionStatGames = 0, missingCatchLogs = 0, catchCountMismatches = 0, receivingYardsTotalMismatches = 0;
let verifiedMultipleLateralReconciliations = 0, unresolvedReceivingYardsTotalMismatches = 0;
const mismatchExamples = [], receivingYardsMismatchExamples = [];
for (const row of stats) {
  const rawReceptions = row.stats?.receptions;
  if (rawReceptions == null || rawReceptions === '' || !Number.isFinite(Number(rawReceptions))) continue;
  const receptions = Number(rawReceptions);
  const key = `${row.gsis_id}|${row.game_id}`;
  const pbpCatches = catchCounts.get(key) || 0;
  if (receptions > 0) {
    receptionStatGames++;
    if (!pbpCatches) missingCatchLogs++;
    if (pbpCatches !== receptions) {
      catchCountMismatches++;
      if (mismatchExamples.length < 12) mismatchExamples.push({
        player: row.gsis_id, game_id: row.game_id, week: row.week,
        boxScoreReceptions: receptions, pbpCompletedPasses: pbpCatches
      });
    }
  }
  const boxScoreReceivingYards = Number(row.stats?.receiving_yards);
  if (row.stats?.receiving_yards == null || row.stats.receiving_yards === '' || !Number.isFinite(boxScoreReceivingYards)) continue;
  const knownCatchYards = receiverYardsKnownCounts.get(key) || 0;
  const missingLateralYards = lateralYardsMissingCounts.get(key) || 0;
  if (knownCatchYards !== pbpCatches || missingLateralYards > 0) continue;
  const pbpReceivingYards = (receiverYardsTotals.get(key) ?? 0) + (lateralYardsTotals.get(key) ?? 0);
  if (pbpReceivingYards !== boxScoreReceivingYards) {
    receivingYardsTotalMismatches++;
    const lateralAdjustment = verifiedLateralAdjustments.get(key) || null;
    const lateralReconciles = Boolean(lateralAdjustment
      && pbpReceivingYards + Number(lateralAdjustment.netLateralAdjustmentYards) === boxScoreReceivingYards);
    if (lateralReconciles) verifiedMultipleLateralReconciliations++;
    else unresolvedReceivingYardsTotalMismatches++;
    if (receivingYardsMismatchExamples.length < 20) receivingYardsMismatchExamples.push({
      player: row.gsis_id, game_id: row.game_id, week: row.week,
      boxScoreReceivingYards, pbpReceiverYards: receiverYardsTotals.get(key) || 0,
      pbpLateralYards: lateralYardsTotals.get(key) || 0,
      pbpCombinedReceivingYards: pbpReceivingYards,
      boxScoreReceptions: receptions, pbpCompletedPasses: pbpCatches,
      classification: lateralReconciles ? 'verified_multi_lateral_limitation' : 'unresolved',
      netLateralAdjustmentYards: lateralAdjustment?.netLateralAdjustmentYards ?? null,
      gamebookEvidence: lateralAdjustment?.gamebookEvidence ?? null,
      gamebookSource: lateralAdjustment?.gamebookSource ?? null,
      plays: pbp.filter(p => p.game_id === row.game_id
        && (p.receiver_player_id === row.gsis_id || p.lateral_receiver_player_id === row.gsis_id))
        .map(p => ({
          play_id: p.play_id, play_type: p.play_type, complete_pass: p.complete_pass,
          receiver_player_id: p.receiver_player_id, receiving_yards: p.receiving_yards,
          lateral_receiver_player_id: p.lateral_receiver_player_id,
          lateral_receiving_yards: p.lateral_receiving_yards,
          yards_gained: p.yards_gained, desc: p.desc,
        }))
    });
  }
}
let longestLogMismatches = 0;
const longestLogMismatchExamples = [];
let snapOnlyAppearances = 0;
for (const [playerId, player] of Object.entries(study.players || {})) {
  const games = player.fullGames || [];
  snapOnlyAppearances += games.filter(g => g.appearanceSource === 'snaps_only_stats_unknown').length;
  const expectedLast5 = games.slice(-5).map(game => {
    const key = `${playerId}|${game.game_id}`;
    const receptions = game.stats?.receptions;
    const catches = catchCounts.get(key) || 0;
    if (receptions == null || receptions === '' || !Number.isFinite(Number(receptions))) return null;
    if (Number(receptions) === 0 && catches === 0) return 0;
    if (Number(receptions) > 0 && catches === Number(receptions) && (receiverYardsKnownCounts.get(key) || 0) === catches && longest.has(key)) return longest.get(key);
    return null;
  });
  const storedTendency = player.tendencies?.longest_reception;
  // No tendency is correct when every appearance is unknown. Treat that as
  // an all-null window, not as an empty array and a false-positive mismatch.
  const actualLast5 = storedTendency?.last5
    || (expectedLast5.every(value => value == null) ? expectedLast5 : []);
  if (JSON.stringify(expectedLast5) !== JSON.stringify(actualLast5)) {
    longestLogMismatches++;
    if (longestLogMismatchExamples.length < 12) longestLogMismatchExamples.push({
      player: playerId, expectedLast5, actualLast5
    });
  }
}
const playersWithLongest = Object.values(study.players || {}).filter(p => p.tendencies?.longest_reception).length;
const longestAppearanceN = Object.values(study.players || {}).reduce((n, p) => n + (p.tendencies?.longest_reception?.n || 0), 0);
const report = {
  season: 2026, cutoffWeek, sourceRows: {
    stats_player: rawStats.length, pbp: rawPbp.length, snap_counts: rawSnaps.length,
    schedules: rawSchedules.length, players: rawPlayers.length
  },
  pregameCutoffs: cutoffAudit,
  normalized: {
    regularSeasonPlayerGameRows: stats.length, regularSeasonPbpRows: pbp.length,
    completedScheduledGames: completedGames.length,
    playerRecords: Object.keys(study.players || {}).length,
    snapIdentityAudit
  },
  defense: {
    positionMetricTeamRows: defenseMetricRows,
    rowsWithIncompleteLast5: incompleteLast5,
    incompleteRowsByPositionMetric: Object.entries(incompleteDefenseRows.reduce((acc, row) => {
      const key = `${row.position}|${row.metric}`;
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {})).map(([key, count]) => ({ positionMetric: key, count })).sort((a,b) => b.count-a.count || a.positionMetric.localeCompare(b.positionMetric)),
    incompleteRows: incompleteDefenseRows,
    missingOpponentGameRows: defenseMissingRows,
    epaOpportunityAudit: (() => {
      const statusCounts = {};
      const incompleteExamples = [];
      for (const [position, metrics] of Object.entries(study.defenseRanks || {})) {
        for (const [metric, teams] of Object.entries(metrics || {})) {
          if (!['passing_epa', 'rushing_epa', 'receiving_epa'].includes(metric)) continue;
          for (const [team, row] of Object.entries(teams || {})) {
            for (const game of row.gameLog || []) {
              const status = game.dataStatus || 'unknown';
              statusCounts[status] = (statusCounts[status] || 0) + 1;
              if (['missing', 'unmapped_opportunity_player', 'missing_pbp_game', 'missing_source_stat_for_opportunity'].includes(status)) {
                if (incompleteExamples.length < 40) incompleteExamples.push({
                  position, metric, team, game_id: game.game_id,
                  opportunityCount: game.opportunityCount, dataStatus: status
                });
              }
            }
          }
        }
      }
      return { statusCounts, incompleteExamples };
    })(),
    rbRushingYardsLast5: defense.sort((a,b)=>a.team.localeCompare(b.team))
  },
  longestReception: {
    playersWithTendency: playersWithLongest,
    playerAppearancesInLogs: longestAppearanceN,
    snapOnlyAppearancesAdded: snapOnlyAppearances,
    playerGameLast5LogMismatches: longestLogMismatches,
    longestLogMismatchExamples,
    playerGamesWithReceptions: receptionStatGames,
    playerGamesMissingPbpCatch: missingCatchLogs,
    playerGamesWithCatchCountMismatch: catchCountMismatches,
    receivingYardsTotalMismatches,
    receivingYardsReconciliation: {
      rawMismatchCount: receivingYardsTotalMismatches,
      verifiedMultipleLateralReconciliations,
      unresolvedMismatchCount: unresolvedReceivingYardsTotalMismatches,
    },
    receivingYardsMismatchExamples,
    mismatchExamples
  }
};
console.log('GRIDIRON_EDGE_LIVE_AUDIT ' + JSON.stringify(report));
const summary = [
  '# Gridiron Edge live 2026 data audit',
  '',
  `Cutoff week: **${cutoffWeek}**; completed scheduled games: **${completedGames.length}**.`,
  '',
  '## Source and normalized rows',
  '',
  '| Dataset | Rows |',
  '|---|---:|',
  ...Object.entries(report.sourceRows).map(([name, count]) => `| ${name} | ${count.toLocaleString()} |`),
  '',
  `Normalized player-game rows: **${stats.length.toLocaleString()}**; PBP rows: **${pbp.length.toLocaleString()}**; player records: **${report.normalized.playerRecords.toLocaleString()}**.`,
  `Snap identity crosswalk: **${snapIdentityMatched.toLocaleString()} / ${snaps.length.toLocaleString()}** matched (${snapIdentityAudit.matchRate ?? 'n/a'}); unmatched: **${snapIdentityAudit.unmatched.toLocaleString()}**.`,
  '',
  '## Target-game pregame cutoff audit',
  '',
  `Target games checked: **${cutoffAudit.targetGamesChecked.toLocaleString()}**; missing target kickoff timestamps: **${cutoffAudit.targetGamesMissingKickoff.length.toLocaleString()}**; eligible game links checked: **${cutoffAudit.eligibleGameLinks.toLocaleString()}**; same-week earlier games included: **${cutoffAudit.sameWeekPriorGamesIncluded.toLocaleString()}**; same-week later games excluded: **${cutoffAudit.sameWeekLaterGamesExcluded.toLocaleString()}**; leakage violations: **${cutoffAudit.violations.length.toLocaleString()}**.`,
  '',
  '## Defensive sample completeness',
  '',
  `Position/metric/team rows: **${defenseMetricRows.toLocaleString()}**; rows with incomplete last-five samples: **${incompleteLast5.toLocaleString()}**; missing opponent-game records: **${defenseMissingRows.toLocaleString()}**.`,
  '',
  '| Defense | RB rush allowed, last 5 | Games observed / scheduled | Complete |',
  '|---|---:|---:|---|',
  ...report.defense.rbRushingYardsLast5.map(r => `| ${r.team} | ${r.last5Allowed ?? '—'} | ${r.last5N} / ${r.last5ScheduledN} | ${r.last5Complete ? 'yes' : 'no'} |`),
  '',
  '## Longest reception PBP cross-check',
  '',
  `Players with longest-reception tendency: **${playersWithLongest.toLocaleString()}**; appearances in logs: **${longestAppearanceN.toLocaleString()}**.`,
   `Player-games with receptions: **${receptionStatGames.toLocaleString()}**; missing PBP catch: **${missingCatchLogs.toLocaleString()}**; catch-count mismatches: **${catchCountMismatches.toLocaleString()}**; player-game receiving-yard total mismatches (including lateral yards): **${receivingYardsTotalMismatches.toLocaleString()}**.`,
  '',
  mismatchExamples.length ? 'First catch-count mismatch examples are included in the workflow log.' : 'No catch-count mismatch examples.',
  '',
  'First player-game receiving-yard total mismatches (if any) are included in the workflow log.'
];
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
if (cutoffAudit.violations.length) {
  console.error('PREGAME_CUTOFF_VIOLATIONS ' + JSON.stringify(cutoffAudit.violations.slice(0, 25)));
  throw new Error(`Pregame cutoff audit found ${cutoffAudit.violations.length} leakage/selection violations.`);
}
