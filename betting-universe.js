'use strict';

const OFFENSE_SKILL = new Set(['RB', 'WR', 'TE']);
const DEFENSE = new Set(['DL', 'LB', 'DB']);
const OFFENSE_SNAP_FIELDS = ['offense_snaps', 'offensive_snaps'];
const DEFENSE_SNAP_FIELDS = ['defense_snaps', 'def_snaps'];

function firstPositive(row, fields) {
  for (const field of fields) {
    const value = Number(row?.[field]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return 0;
}
function rankOf(player) {
  const value = Number(player?.depth_rank);
  return Number.isFinite(value) && value > 0 ? value : null;
}
function priorGameRows(player, snapsByGame, scheduleByGame, kickoffMs) {
  const id = String(player?.gsis_id || '');
  const team = String(player?.team || '').toUpperCase();
  const rows = [];
  for (const [gameId, gameRows] of Object.entries(snapsByGame || {})) {
    const game = scheduleByGame?.[gameId];
    const gameKickoff = Date.parse(game?.kickoff_iso || game?.kickoff || '');
    if (!Number.isFinite(gameKickoff) || gameKickoff >= kickoffMs) continue;
    for (const row of gameRows || []) {
      if (String(row.gsis_id || row.player_id || '') !== id) continue;
      if (team && row.team && String(row.team).toUpperCase() !== team) continue;
      rows.push({ ...row, _kickoff: gameKickoff });
    }
  }
  return rows.sort((a, b) => a._kickoff - b._kickoff).slice(-5);
}
function priorPassingAttempts(player, statsByGame, scheduleByGame, kickoffMs) {
  const id = String(player?.gsis_id || '');
  const team = String(player?.team || '').toUpperCase();
  let attempts = 0;
  for (const [gameId, rows] of Object.entries(statsByGame || {})) {
    const game = scheduleByGame?.[gameId];
    const gameKickoff = Date.parse(game?.kickoff_iso || game?.kickoff || '');
    if (!Number.isFinite(gameKickoff) || gameKickoff >= kickoffMs) continue;
    for (const row of rows || []) {
      if (String(row.gsis_id || row.player_id || '') !== id) continue;
      if (team && row.team && String(row.team).toUpperCase() !== team) continue;
      const value = Number(row.attempts ?? row.passing_attempts ?? row.stats?.attempts ?? 0);
      if (Number.isFinite(value)) attempts += value;
    }
  }
  return attempts;
}
function buildPregameBettingUniverse({
  roster = [], snapsByGame = {}, scheduleByGame = {}, statsByGame = {},
  kickoffIso, excludePlayer = () => false, availabilityForPlayer = () => null,
} = {}) {
  const kickoffMs = Date.parse(kickoffIso || '');
  if (!Number.isFinite(kickoffMs)) throw new Error('Betting-universe construction requires a valid target kickoff.');
  const cleanRoster = (roster || []).filter(player => player?.gsis_id && !excludePlayer(player));
  const byTeam = new Map();
  for (const player of cleanRoster) {
    const team = String(player.team || player.club || '').toUpperCase();
    const position = String(player.position || '').toUpperCase();
    if (!team || !position) continue;
    if (!byTeam.has(team)) byTeam.set(team, []);
    byTeam.get(team).push(player);
  }

  const players = [], quarterbacks = [], defensiveSackResearch = [], kickerFieldGoalResearch = [];
  const excluded = { noRecentOffensiveRole: 0, nonStartingQuarterback: 0, unsupportedPosition: 0 };
  const reasons = {};
  for (const [team, teamPlayers] of byTeam.entries()) {
    const qbs = teamPlayers.filter(p => String(p.position).toUpperCase() === 'QB');
    if (qbs.length) {
      const availableQbs = qbs.filter(player => !['out', 'doubtful', 'inactive', 'ir', 'pup', 'suspended']
        .includes(String(availabilityForPlayer(player)?.status || '').toLowerCase()));
      const ranked = availableQbs.map(player => ({
        player, rank: rankOf(player),
        attempts: priorPassingAttempts(player, statsByGame, scheduleByGame, kickoffMs),
      })).sort((a, b) => {
        if (a.rank != null || b.rank != null) return (a.rank ?? 999) - (b.rank ?? 999) || b.attempts - a.attempts;
        return b.attempts - a.attempts;
      });
      const starter = ranked.find(item => item.rank === 1) || ranked.find(item => item.attempts > 0) || ranked[0];
      if (starter) {
        quarterbacks.push({ ...starter.player, bettingRole: 'starting_quarterback',
          bettingRoleEvidence: starter.rank === 1 ? 'pregame_depth_chart_rank_1' : 'prior_passing_attempts',
          priorPassingAttempts: starter.attempts });
        reasons[starter.player.gsis_id] = 'starting_quarterback';
      }
      excluded.nonStartingQuarterback += Math.max(0, qbs.length - (starter ? 1 : 0));
    }
    for (const player of teamPlayers) {
      const position = String(player.position).toUpperCase();
      if (OFFENSE_SKILL.has(position)) {
        const priorSnaps = priorGameRows(player, snapsByGame, scheduleByGame, kickoffMs);
        const offensiveSnaps = priorSnaps.reduce((sum, row) => sum + firstPositive(row, OFFENSE_SNAP_FIELDS), 0);
        const rank = rankOf(player);
        if (offensiveSnaps > 0 || rank === 1) {
          const evidence = offensiveSnaps > 0 ? 'positive_offensive_snaps_in_prior_five_appearances' : 'pregame_depth_chart_rank_1';
          players.push({ ...player, bettingRole: 'offensive_skill_player',
            bettingRoleEvidence: evidence, priorOffensiveSnaps: offensiveSnaps });
          reasons[player.gsis_id] = evidence;
        } else excluded.noRecentOffensiveRole++;
      } else if (DEFENSE.has(position)) {
        const priorSnaps = priorGameRows(player, snapsByGame, scheduleByGame, kickoffMs);
        const defensiveSnaps = priorSnaps.reduce((sum, row) => sum + firstPositive(row, DEFENSE_SNAP_FIELDS), 0);
        if (defensiveSnaps > 0) defensiveSackResearch.push({ ...player,
          bettingRole: 'defensive_sack_market_watch',
          bettingRoleEvidence: 'positive_defensive_snaps_in_prior_five_appearances',
          priorDefensiveSnaps: defensiveSnaps,
          marketStatus: 'not_verified_requires_sportsbook_listing' });
      } else if (position === 'K' && rankOf(player) === 1) {
        kickerFieldGoalResearch.push({ ...player, bettingRole: 'starting_kicker_market_watch',
          bettingRoleEvidence: 'pregame_depth_chart_rank_1',
          marketStatus: 'not_verified_requires_sportsbook_listing' });
      } else if (!['QB', 'OL', 'P', 'LS', 'FB'].includes(position)) {
        excluded.unsupportedPosition++;
      }
    }
  }
  const sortedPlayers = [...quarterbacks, ...players];
  const byPosition = {};
  for (const player of sortedPlayers) byPosition[player.position] = (byPosition[player.position] || 0) + 1;
  return {
    players: sortedPlayers,
    quarterbacks,
    defensiveSackResearch,
    kickerFieldGoalResearch,
    summary: {
      sourceRosterRecords: cleanRoster.length,
      offensiveBettingResearchPlayers: sortedPlayers.length,
      startingQuarterbacks: quarterbacks.length,
      offensiveSkillPlayers: players.length,
      defensiveSackMarketWatch: defensiveSackResearch.length,
      startingKickerMarketWatch: kickerFieldGoalResearch.length,
      byPosition,
      excluded,
      quarterbackTeamsWithoutIdentifiedStarter: Math.max(0, byTeam.size - quarterbacks.length),
      marketAvailabilityVerified: false,
    },
    roleEvidenceByPlayer: reasons,
  };
}

module.exports = { buildPregameBettingUniverse, priorGameRows, priorPassingAttempts };
