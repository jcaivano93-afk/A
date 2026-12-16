'use strict';

const OUT_STATUSES = new Set(['Out', 'IR', 'PUP', 'Suspended', 'Doubtful']);

function average(values) {
  const xs = values.filter(v => Number.isFinite(Number(v))).map(Number);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function auditPlayer({ player, studyPlayer, snapsByGame = {}, rosterHistory = [], injuriesRows = [], rosterRows = [], scheduleByGame = null, week, depthRank }) {
  const id = String(player.gsis_id || '');
  const games = (studyPlayer?.fullGames || []).slice().sort((a, b) => Number(a.week) - Number(b.week));
  const snapRows = Object.values(snapsByGame).flat().filter(s => String(s.gsis_id || s.player_id || '') === id)
    .sort((a, b) => Number(a.week) - Number(b.week));
  const recentSnaps = snapRows.slice(-3);
  const earlierSnaps = snapRows.slice(0, -3);
  const recentShare = average(recentSnaps.map(s => s.snap_share ?? s.offense_pct ?? s.offense_snap_pct));
  const earlierShare = average(earlierSnaps.map(s => s.snap_share ?? s.offense_pct ?? s.offense_snap_pct));
  const lastGame = games[games.length - 1] || null;
  const priorWeek = lastGame ? Number(lastGame.week) : null;
  const gap = priorWeek == null ? null : Number(week) - priorWeek;
  const priorTeam = lastGame?.team || player.team || null;
  const interveningTeamGames = scheduleByGame && priorWeek != null ? Object.values(scheduleByGame).filter(g =>
    Number(g.week) > priorWeek && Number(g.week) < Number(week) &&
    [g.home_team, g.away_team].map(x => String(x || '').toUpperCase()).includes(String(priorTeam || '').toUpperCase()) &&
    String(g.season_type || g.game_type || 'REG').toUpperCase() === 'REG').length : null;
  const teams = [...new Set([
    ...games.map(g => g.team),
    ...rosterHistory.filter(r => String(r.gsis_id) === id).map(r => r.team || r.club),
  ].filter(Boolean).map(String))];
  const injury = require('./gaps').reconcileInjury({ injuriesRows, rosterRows, gsisId: id, week });
  const currentRoster = rosterHistory.find(r => String(r.gsis_id) === id && Number(r.week) === Number(week)) || player;
  const currentTeam = currentRoster.team || currentRoster.club || player.team || null;
  const currentWeekSnap = snapRows.find(s => Number(s.week) === Number(week)) || null;
  const currentSnapCount = Number(currentWeekSnap?.offense_snaps ?? currentWeekSnap?.offensive_snaps ?? 0);
  const flags = [];

  if (!studyPlayer || games.length < 3) flags.push({ code: 'short_history', severity: 'review', detail: `Only ${games.length} verified player game appearances are in the study history.` });
  if (gap != null && (interveningTeamGames != null ? interveningTeamGames > 0 : gap >= 2)) flags.push({ code: 'return_after_absence', severity: 'review', detail: `Last recorded appearance was week ${priorWeek}; ${interveningTeamGames == null ? 'the gap needs review' : interveningTeamGames + ' team game(s) occurred'} before week ${week}.` });
  if (teams.length > 1) flags.push({ code: 'team_change', severity: 'review', detail: `Season records show multiple teams: ${teams.join(', ')}.` });
  if (recentShare != null && recentShare < 0.4) flags.push({ code: 'low_recent_snap_share', severity: 'context', detail: `Recent three-appearance offensive snap share is ${Math.round(recentShare * 100)}%.` });
  if (recentShare != null && earlierShare != null && recentShare - earlierShare >= 0.2) flags.push({ code: 'role_increase', severity: 'review', detail: `Recent snap share rose from ${Math.round(earlierShare * 100)}% to ${Math.round(recentShare * 100)}%.` });
  if (depthRank != null && Number(depthRank) > 2) flags.push({ code: 'depth_chart_change_or_depth', severity: 'context', detail: `Listed depth rank is ${depthRank}; verify current role against snaps.` });
  if (currentSnapCount > 0 && !games.some(g => Number(g.week) === Number(week))) {
    flags.push({ code: 'current_week_snap_without_stats', severity: 'review', detail: 'Offensive snaps exist without a matching player-stat appearance row.' });
  }
  if (!injury.source || injury.source === 'none') flags.push({ code: 'no_current_injury_record', severity: 'context', detail: 'No matching current-week injury or game-status row was found.' });
  if (!id) flags.push({ code: 'missing_identity', severity: 'block', detail: 'No GSIS player ID; identity cannot be safely reconciled.' });

  const hardOut = !injury.playable;
  const reviewRequired = flags.some(f => f.severity === 'review' || f.severity === 'block');
  const queryName = player.full_name || player.display_name || player.name || id;
  const searchQueries = [
    `"${queryName}" ${currentTeam || ''} NFL injury practice status ${new Date().getUTCFullYear()} week ${week}`.trim(),
    `"${queryName}" ${currentTeam || ''} NFL roster practice squad elevation depth chart ${new Date().getUTCFullYear()} week ${week}`.trim(),
  ];

  return {
    gsis_id: id, name: queryName, position: player.position || studyPlayer?.position || null,
    team: currentTeam, week: Number(week), gamesInStudy: games.length,
    lastAppearanceWeek: priorWeek, appearanceGapWeeks: gap,
    recentSnapShare: recentShare, earlierSnapShare: earlierShare,
    depthRank: depthRank == null ? null : Number(depthRank),
    injury, flags, hardOut, reviewRequired,
    status: hardOut ? 'ineligible_medical_status' : (reviewRequired ? 'needs_individual_verification' : 'data_reconciled'),
    externalSearchStatus: reviewRequired ? 'pending' : 'not_required',
    searchQueries: reviewRequired ? searchQueries : [],
    decision: hardOut ? 'exclude' : (reviewRequired ? 'hold_from_final_picks_until_verified' : 'eligible_for_candidate_generation'),
  };
}

function auditGameRoster({ roster, study, snapsByGame, rosterHistory, injuriesRows, rosterRows, scheduleByGame, week }) {
  return (roster || []).map(player => auditPlayer({
    player, studyPlayer: study?.players?.[player.gsis_id], snapsByGame,
    rosterHistory: rosterHistory || [], injuriesRows: injuriesRows || [],
    rosterRows: rosterRows || [], scheduleByGame: scheduleByGame || null, week, depthRank: player.depth_rank,
  }));
}

module.exports = { auditPlayer, auditGameRoster, OUT_STATUSES };
