'use strict';
const fs = require('fs');
const path = require('path');
const { normalizeStats, normalizePbp, normalizeSnaps, normalizeSchedules } = require('./normalize');
const { buildStudy } = require('./study');

const DATA = path.join(__dirname, 'data');
function read(name) { return JSON.parse(fs.readFileSync(path.join(DATA, name + '.json'), 'utf8')); }
function completed(game) {
  return game.home_score != null && game.home_score !== '' && game.away_score != null && game.away_score !== '';
}
function add(map, key, value) { if (!map.has(key)) map.set(key, value); }

const rawStats = read('stats_player');
const rawPbp = read('pbp');
const rawSnaps = read('snap_counts');
const rawSchedules = read('schedules');
const stats = normalizeStats(rawStats).filter(r => String(r.season_type || 'REG').toUpperCase() === 'REG');
const pbp = normalizePbp(rawPbp).filter(r => String(r.season_type || 'REG').toUpperCase() === 'REG');
const snaps = normalizeSnaps(rawSnaps);
const schedules = normalizeSchedules(rawSchedules).filter(g => String(g.season_type || 'REG').toUpperCase() === 'REG');
const scheduleByGame = Object.fromEntries(schedules.map(g => [g.game_id, g]));
const snapsByGame = {};
for (const row of snaps) if (row.game_id) (snapsByGame[row.game_id] ||= []).push(row);
const completedGames = schedules.filter(completed);
const cutoffWeek = completedGames.reduce((max, g) => Math.max(max, Number(g.week) || 0), 0);
if (!stats.length || !pbp.length || !completedGames.length || !cutoffWeek) throw new Error('Insufficient normalized 2026 regular-season data to audit.');

const study = buildStudy({ stats, snapsByGame, scheduleByGame, currentWeek: cutoffWeek, cutoffWeek, pbp });
const defense = [];
let defenseMissingRows = 0, defenseMetricRows = 0, incompleteLast5 = 0;
for (const [position, metrics] of Object.entries(study.defenseRanks || {})) {
  for (const [metric, teams] of Object.entries(metrics)) {
    for (const [team, row] of Object.entries(teams)) {
      defenseMetricRows++;
      if (!row.last5Complete) incompleteLast5++;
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

const catchCounts = new Map(), longest = new Map(), longestPlay = new Map();
for (const play of pbp) {
  if (Number(play.complete_pass) !== 1 || !play.receiver_player_id || !play.game_id) continue;
  const key = `${play.receiver_player_id}|${play.game_id}`;
  catchCounts.set(key, (catchCounts.get(key) || 0) + 1);
  const yards = Number(play.receiving_yards);
  if (Number.isFinite(yards) && yards > (longest.get(key) ?? -Infinity)) {
    longest.set(key, yards);
    longestPlay.set(key, { receiving_yards: yards, yards_gained: Number(play.yards_gained), play_id: play.play_id, play_type: play.play_type, lateral_reception: play.lateral_reception, lateral_receiver_player_id: play.lateral_receiver_player_id });
  }
}
let receptionStatGames = 0, missingCatchLogs = 0, catchCountMismatches = 0, longestOverReceivingYards = 0;
const mismatchExamples = [], longestExceedsExamples = [];
for (const row of stats) {
  const receptions = Number(row.stats?.receptions || 0);
  if (receptions <= 0) continue;
  receptionStatGames++;
  const key = `${row.gsis_id}|${row.game_id}`;
  const pbpCatches = catchCounts.get(key) || 0;
  if (!pbpCatches) missingCatchLogs++;
  if (pbpCatches !== receptions) {
    catchCountMismatches++;
    if (mismatchExamples.length < 12) mismatchExamples.push({
      player: row.gsis_id, game_id: row.game_id, week: row.week,
      boxScoreReceptions: receptions, pbpCompletedPasses: pbpCatches
    });
  }
  const longestCatch = longest.get(key);
  const receivingYards = Number(row.stats?.receiving_yards);
  if (longestCatch != null && Number.isFinite(receivingYards) && longestCatch > receivingYards) {
    longestOverReceivingYards++;
    if (longestExceedsExamples.length < 20) longestExceedsExamples.push({
      player: row.gsis_id, game_id: row.game_id, week: row.week,
      receptions, receivingYards, longestPbpCatch: longestCatch,
      play: longestPlay.get(key) || null
    });
  }
}
const playersWithLongest = Object.values(study.players || {}).filter(p => p.tendencies?.longest_reception).length;
const longestAppearanceN = Object.values(study.players || {}).reduce((n, p) => n + (p.tendencies?.longest_reception?.n || 0), 0);
const report = {
  season: 2026, cutoffWeek, sourceRows: {
    stats_player: rawStats.length, pbp: rawPbp.length, snap_counts: rawSnaps.length,
    schedules: rawSchedules.length
  },
  normalized: {
    regularSeasonPlayerGameRows: stats.length, regularSeasonPbpRows: pbp.length,
    completedScheduledGames: completedGames.length,
    playerRecords: Object.keys(study.players || {}).length
  },
  defense: {
    positionMetricTeamRows: defenseMetricRows,
    rowsWithIncompleteLast5: incompleteLast5,
    missingOpponentGameRows: defenseMissingRows,
    rbRushingYardsLast5: defense.sort((a,b)=>a.team.localeCompare(b.team))
  },
  longestReception: {
    playersWithTendency: playersWithLongest,
    playerAppearancesInLogs: longestAppearanceN,
    playerGamesWithReceptions: receptionStatGames,
    playerGamesMissingPbpCatch: missingCatchLogs,
    playerGamesWithCatchCountMismatch: catchCountMismatches,
    longestCatchExceedsPlayerReceivingYards: longestOverReceivingYards,
    longestExceedsExamples,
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
  `Player-games with receptions: **${receptionStatGames.toLocaleString()}**; missing PBP catch: **${missingCatchLogs.toLocaleString()}**; catch-count mismatches: **${catchCountMismatches.toLocaleString()}**; longest catch above player receiving yards: **${longestOverReceivingYards.toLocaleString()}**.`,
  '',
  mismatchExamples.length ? 'First catch-count mismatch examples are included in the workflow log.' : 'No catch-count mismatch examples.',
  '',
  'First longest-catch / receiving-yards discrepancies (if any) are included in the workflow log.'
];
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
