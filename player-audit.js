'use strict';

const OUT_STATUSES = new Set(['Out', 'IR', 'PUP', 'Suspended', 'Doubtful', 'Inactive']);
const ESPNInjuries = require('./espn-injuries');

function average(values) {
  const xs = values.filter(v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))).map(Number);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function auditPlayer({ player, studyPlayer, snapsByGame = {}, rosterHistory = [], injuriesRows = [], rosterRows = [], scheduleByGame = null, week, depthRank, kickoffIso, espnInjuriesFeed = null, playersByGsis = {} }) {
  const id = String(player.gsis_id || '');
  const games = (studyPlayer?.fullGames || []).slice().sort((a, b) => Number(a.week) - Number(b.week));
  const snapRows = Object.values(snapsByGame).flat().filter(s => String(s.gsis_id || s.player_id || '') === id)
    .sort((a, b) => Number(a.week) - Number(b.week));
  const recentSnaps = snapRows.slice(-3);
  const earlierSnaps = snapRows.slice(0, -3);
  const shareFor = s => {
    const position = String(s.position || player.position || '').toUpperCase();
    return s.snap_share ?? (
      ['DL','LB','DB'].includes(position) ? s.defense_pct
        : ['K','P'].includes(position) ? s.st_pct : (s.offense_pct ?? s.offense_snap_pct)
    );
  };
  const recentShare = average(recentSnaps.map(shareFor));
  const earlierShare = average(earlierSnaps.map(shareFor));
  const lastGame = games[games.length - 1] || null;
  const priorWeek = lastGame ? Number(lastGame.week) : null;
  const gap = priorWeek == null ? null : Number(week) - priorWeek;
  const priorTeam = lastGame?.team || player.team || null;
  const interveningTeamGames = scheduleByGame && priorWeek != null ? Object.values(scheduleByGame).filter(g =>
    Number(g.week) > priorWeek && Number(g.week) < Number(week) &&
    [g.home_team, g.away_team].map(x => String(x || '').toUpperCase()).includes(String(priorTeam || '').toUpperCase()) &&
    String(g.season_type || g.game_type || 'REG').toUpperCase() === 'REG').length : null;
  const priorRosterHistory = rosterHistory.filter(r => String(r.gsis_id) === id &&
    Number(r.week) < Number(week));
  const teams = [...new Set([
    ...games.map(g => g.team),
    ...priorRosterHistory.map(r => r.team || r.club),
    player.team,
  ].filter(Boolean).map(String))];
  const injury = require('./gaps').reconcileInjury({ injuriesRows, rosterRows, gsisId: id, week, kickoffIso });
  const currentRoster = player;
  const currentTeam = currentRoster.team || currentRoster.club || player.team || null;
  // ESPN is retained as a separate cross-check; it does not override the NFL.com inactive decision.
  const espnMatch = ESPNInjuries.findPlayerInjury({ feed: espnInjuriesFeed, team: currentTeam,
    name: currentRoster.full_name || currentRoster.display_name || currentRoster.name || id,
    espnId: currentRoster.espn_id || playersByGsis[id]?.espn_id, kickoffIso });
  const espnInjury = { source: 'ESPN', feedTimestamp: espnInjuriesFeed?.feedTimestamp || null,
    fetchedAt: espnInjuriesFeed?.fetchedAt || null, ...espnMatch };
  const currentWeekSnap = snapRows.find(s => Number(s.week) === Number(week)) || null;
  const currentPosition = String(player.position || studyPlayer?.position || '').toUpperCase();
  const defensivePosition = ['DL','LB','DB','DE','DT','NT','EDGE','ED','ILB','OLB','MLB','LOLB','ROLB','CB','S','FS','SS'].includes(currentPosition);
  const specialTeamsPosition = ['K','P'].includes(currentPosition);
  const currentSnapRaw = defensivePosition
    ? (currentWeekSnap?.defense_snaps ?? currentWeekSnap?.def_snaps)
    : specialTeamsPosition
      ? (currentWeekSnap?.st_snaps ?? currentWeekSnap?.special_teams_snaps)
      : (currentWeekSnap?.offense_snaps ?? currentWeekSnap?.offensive_snaps);
  const currentSnapCount = currentSnapRaw == null || currentSnapRaw === '' ? null : Number(currentSnapRaw);
  const flags = [];

  if (!studyPlayer || games.length < 3) flags.push({ code: 'short_history', severity: 'warning', detail: `Only ${games.length} verified player game appearances are in the study history.` });
  if (gap != null && (interveningTeamGames != null ? interveningTeamGames > 0 : gap >= 2)) flags.push({ code: 'return_after_absence', severity: 'warning', detail: `Last recorded appearance was week ${priorWeek}; ${interveningTeamGames == null ? 'the gap needs review' : interveningTeamGames + ' team game(s) occurred'} before week ${week}.` });
  if (teams.length > 1) flags.push({ code: 'team_change', severity: 'warning', detail: `Season records show multiple teams: ${teams.join(', ')}.` });
  if (recentShare != null && recentShare < 0.4) flags.push({ code: 'low_recent_snap_share', severity: 'warning', detail: `Recent three-appearance offensive snap share is ${Math.round(recentShare * 100)}%.` });
  if (recentShare != null && earlierShare != null && recentShare - earlierShare >= 0.2) flags.push({ code: 'role_increase', severity: 'warning', detail: `Recent snap share rose from ${Math.round(earlierShare * 100)}% to ${Math.round(recentShare * 100)}%.` });
  if (depthRank != null && Number(depthRank) > 2) flags.push({ code: 'depth_chart_change_or_depth', severity: 'warning', detail: `Listed depth rank is ${depthRank}; verify current role against snaps.` });
  if (currentSnapCount > 0 && !games.some(g => Number(g.week) === Number(week))) {
    flags.push({ code: 'current_week_snap_without_stats', severity: 'warning', detail: 'Offensive snaps exist without a matching player-stat appearance row.' });
  }
  if (injury.status === 'unknown') flags.push({ code: 'no_current_injury_record', severity: 'review', detail: 'No verified current-week active/inactive status was found; hold until verified.' });
  if (injury.status === 'questionable') flags.push({ code: 'questionable_medical_status', severity: 'review', detail: 'Player has a questionable medical designation; hold until game availability is confirmed.' });
  if (!id) flags.push({ code: 'missing_identity', severity: 'block', detail: 'No GSIS player ID; identity cannot be safely reconciled.' });

  const hardOut = injury.status === 'out' || injury.playable === false;
  const availabilityHold = !hardOut && injury.status !== 'available';
  const researchFlags = flags.filter(f => f.severity === 'warning');
  const blockingFlags = flags.filter(f => f.severity === 'block');
  const reviewRequired = availabilityHold || blockingFlags.length > 0;
  const needsIndividualReview = reviewRequired || researchFlags.length > 0;
  const queryName = player.full_name || player.display_name || player.name || id;
  const searchQueries = [
    `"${queryName}" ${currentTeam || ''} NFL injury practice status ${new Date().getUTCFullYear()} week ${week}`.trim(),
    `"${queryName}" ${currentTeam || ''} NFL roster practice squad elevation depth chart ${new Date().getUTCFullYear()} week ${week}`.trim(),
  ];

  return {
    gsis_id: id, name: queryName, position: player.position || studyPlayer?.position || null,
    team: currentTeam, espn_id: String(currentRoster.espn_id || playersByGsis[id]?.espn_id || '') || null,
    week: Number(week), gamesInStudy: games.length,
    lastAppearanceWeek: priorWeek, appearanceGapWeeks: gap,
    recentSnapShare: recentShare, earlierSnapShare: earlierShare,
    depthRank: depthRank == null ? null : Number(depthRank),
    injury, espnInjury, flags, researchFlags, hardOut, availabilityHold, reviewRequired, needsIndividualReview,
    status: hardOut ? 'ineligible_medical_status' : (reviewRequired ? 'needs_individual_verification' : researchFlags.length ? 'eligible_with_research_cautions' : 'data_reconciled'),
    externalSearchStatus: needsIndividualReview ? 'pending' : 'not_required',
    searchQueries: needsIndividualReview ? searchQueries : [],
    decision: hardOut ? 'exclude' : (reviewRequired ? 'hold_for_availability_confirmation' : 'eligible_for_candidate_generation_with_research_cautions'),
  };
}

function verificationPriority(audit) {
  const codes = new Set((audit.flags || []).map(f => f.code));
  let score = 0;
  if (codes.has('current_week_snap_without_stats')) score += 12;
  if (codes.has('team_change')) score += 10;
  if (codes.has('return_after_absence')) score += 9;
  if (codes.has('short_history')) score += 8;
  if (codes.has('role_increase')) score += 6;
  if (codes.has('depth_chart_change_or_depth')) score += 3;
  if (codes.has('low_recent_snap_share')) score += 2;
  if (!audit.gsis_id) score -= 20;
  return score;
}

function auditGameRoster({ roster, study, snapsByGame, rosterHistory, injuriesRows, rosterRows, scheduleByGame, week, kickoffIso, espnInjuriesFeed = null, playersByGsis = {} }) {
  return (roster || []).map(player => auditPlayer({
    player, studyPlayer: study?.players?.[player.gsis_id], snapsByGame,
    rosterHistory: rosterHistory || [], injuriesRows: injuriesRows || [],
    rosterRows: rosterRows || [], scheduleByGame: scheduleByGame || null, week, kickoffIso, depthRank: player.depth_rank,
    espnInjuriesFeed, playersByGsis,
  }));
}

module.exports = { auditPlayer, auditGameRoster, verificationPriority, OUT_STATUSES };
