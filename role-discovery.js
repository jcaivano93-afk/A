'use strict';

// Discovery is deliberately separate from availability and prediction.
// It surfaces players whose current role deserves research; it never clears
// injury holds or manufactures a probability from a small sample.
function finite(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
    ? Number(value) : null;
}
function playerId(row) { return String(row?.gsis_id || row?.player_id || ''); }
function snapShare(row, position) {
  const pos = String(position || row?.position || '').toUpperCase();
  const raw = ['DL','LB','DB'].includes(pos)
    ? (row?.defense_pct ?? row?.snap_share)
    : ['K','P'].includes(pos) ? (row?.st_pct ?? row?.snap_share)
      : (row?.offense_pct ?? row?.offense_snap_pct ?? row?.snap_share);
  return finite(raw);
}
function snapCount(row, position) {
  const pos = String(position || row?.position || '').toUpperCase();
  const raw = ['DL','LB','DB'].includes(pos)
    ? (row?.defense_snaps ?? row?.def_snaps)
    : ['K','P'].includes(pos) ? (row?.st_snaps ?? row?.special_teams_snaps)
      : (row?.offense_snaps ?? row?.offensive_snaps);
  return finite(raw);
}
function average(values) {
  const known = values.filter(v => v !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
}
function orderedSnaps(player, snapsByGame, scheduleByGame, kickoffIso) {
  const cutoff = Date.parse(kickoffIso || '');
  const rows = [];
  for (const [gameId, gameRows] of Object.entries(snapsByGame || {})) {
    const game = scheduleByGame?.[gameId];
    const kickoff = Date.parse(game?.kickoff_iso || '');
    if (Number.isFinite(cutoff) && (!Number.isFinite(kickoff) || kickoff >= cutoff)) continue;
    for (const row of gameRows || []) {
      if (playerId(row) !== String(player.gsis_id || '')) continue;
      rows.push({ ...row, _gameId: gameId, _kickoff: Number.isFinite(kickoff) ? kickoff : 0 });
    }
  }
  return rows.sort((a, b) => a._kickoff - b._kickoff || Number(a.week || 0) - Number(b.week || 0));
}
function positionKey(value) {
  const pos = String(value || '').toUpperCase();
  return ['HB','FB'].includes(pos) ? 'RB' : pos;
}

function discoverRoleOpportunities({
  roster = [], studyPlayers = {}, snapsByGame = {}, scheduleByGame = {},
  injuriesByPlayer = {}, kickoffIso = null,
}) {
  const supportedPositions = new Set(['QB','RB','HB','FB','WR','TE']);
  const players = (roster || []).filter(row => row?.gsis_id &&
    supportedPositions.has(String(row.position || '').toUpperCase()));
  const byTeamPosition = new Map();
  for (const row of players) {
    const key = `${String(row.team || '').toUpperCase()}|${positionKey(row.position)}`;
    if (!byTeamPosition.has(key)) byTeamPosition.set(key, []);
    byTeamPosition.get(key).push(row);
  }

  return players.map(player => {
    const id = String(player.gsis_id);
    const position = positionKey(player.position);
    const study = studyPlayers?.[id] || null;
    const fullGames = study?.fullGames || [];
    const snaps = orderedSnaps(player, snapsByGame, scheduleByGame, kickoffIso);
    const recent = snaps.slice(-3);
    const prior = snaps.slice(-6, -3);
    const recentShare = average(recent.map(row => snapShare(row, position)));
    const priorShare = average(prior.map(row => snapShare(row, position)));
    const recentCount = average(recent.map(row => snapCount(row, position)));
    const priorCount = average(prior.map(row => snapCount(row, position)));
    const depthRank = finite(player.depth_rank);
    const injury = injuriesByPlayer[id] || { status: 'unknown', playable: null };
    const availabilityStatus = String(injury.status || 'unknown').toLowerCase();
    if (['out','doubtful','inactive','ir','pup','suspended'].includes(availabilityStatus)) return null;
    const reasons = [];

    if (depthRank === 1 && fullGames.length < 4) {
      reasons.push({ code: 'low_history_depth_starter', detail: 'Listed first on the available depth chart but has fewer than four recorded player-game appearances.' });
    }
    if (depthRank === 2) {
      const peers = byTeamPosition.get(`${String(player.team || '').toUpperCase()}|${position}`) || [];
      const first = peers.find(row => finite(row.depth_rank) === 1);
      const firstStatus = first ? (injuriesByPlayer[String(first.gsis_id)] || {}).status : null;
      if (first && ['out','doubtful'].includes(String(firstStatus || '').toLowerCase())) {
        reasons.push({ code: 'replacement_opportunity', detail: 'Second on the available depth chart behind a same-position player listed out or doubtful.' });
      } else if (fullGames.length < 4) {
        reasons.push({ code: 'low_history_depth_two', detail: 'Listed second on the available depth chart with fewer than four recorded player-game appearances.' });
      }
    }
    if (recentShare != null && priorShare != null && recent.length >= 2 && prior.length >= 2 && recentShare - priorShare >= 0.15) {
      reasons.push({ code: 'rising_snap_share', detail: `Average recent snap share increased from ${Math.round(priorShare * 100)}% to ${Math.round(recentShare * 100)}%.` });
    }
    if (recentCount != null && priorCount != null && recent.length >= 2 && prior.length >= 2 &&
        recentCount >= priorCount * 1.25 && recentCount - priorCount >= 5) {
      reasons.push({ code: 'rising_snap_volume', detail: `Average recent snap count increased from ${Math.round(priorCount)} to ${Math.round(recentCount)}.` });
    }

    return {
      gsis_id: id,
      name: player.full_name || player.display_name || player.name || id,
      team: player.team || null,
      position: player.position || null,
      depthRank: depthRank,
      appearances: fullGames.length,
      recentSnapShare: recentShare,
      priorSnapShare: priorShare,
      availabilityStatus,
      availabilityHold: !['available','active'].includes(availabilityStatus),
      researchOnly: true,
      discoveryStatus: reasons.length ? 'watchlist' : 'no_role_change_signal',
      reasons,
    };
  }).filter(row => row && row.reasons.length > 0)
    .sort((a, b) => b.reasons.length - a.reasons.length ||
      (a.depthRank ?? 99) - (b.depthRank ?? 99) ||
      a.name.localeCompare(b.name));
}

module.exports = { discoverRoleOpportunities };
