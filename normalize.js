'use strict';

const { normalizePosition } = require('./prop-catalog');

const STAT_MAP = {
  passing_yards: 'passing_yards',
  passing_tds: 'passing_tds',
  pass_tds: 'passing_tds',
  interceptions: 'passing_interceptions',
  completions: 'completions',
  attempts: 'attempts',
  sacks_suffered: 'sacks_suffered',
  passing_air_yards: 'passing_air_yards',
  passing_yards_after_catch: 'passing_yards_after_catch',
  passing_epa: 'passing_epa',
  passing_cpoe: 'passing_cpoe',
  rushing_yards: 'rushing_yards',
  rush_attempts: 'carries',
  rushing_tds: 'rushing_tds',
  rushing_epa: 'rushing_epa',
  receiving_yards: 'receiving_yards',
  receptions: 'receptions',
  targets: 'targets',
  receiving_tds: 'receiving_tds',
  receiving_air_yards: 'receiving_air_yards',
  receiving_yards_after_catch: 'receiving_yards_after_catch',
  receiving_epa: 'receiving_epa',
  target_share: 'target_share',
  air_yards_share: 'air_yards_share',
  wopr: 'wopr',
  fg_made: 'fg_made',
  xp_made: 'pat_made',
  sacks: 'def_sacks',
  tackles_solo: 'def_tackles_solo',
  tackles_assists: 'def_tackle_assists',
  tackles_for_loss: 'def_tackles_for_loss',
  qb_hits: 'def_qb_hits',
  forced_fumbles: 'def_fumbles_forced',
  defensive_interceptions: 'def_interceptions',
  passes_defended: 'def_pass_defended',
  defensive_tds: 'def_tds',
  fg_attempts: 'fg_att',
  fg_long: 'fg_long',
  xp_attempts: 'pat_att',
  punt_returns: 'punt_returns',
  punt_return_yards: 'punt_return_yards',
  kickoff_returns: 'kickoff_returns',
  kickoff_return_yards: 'kickoff_return_yards',
  special_teams_tds: 'special_teams_tds',
  defensive_safeties: 'def_safeties',
};
function normalizeStats(rows) {
  return rows.map(r => {
    if (r.gsis_id == null && r.player_id != null) r.gsis_id = r.player_id;
    if (r.team == null) r.team = r.recent_team || r.team_abbr || r.club || null;
    if (r.position) r.position = normalizePosition(r.position);
    const stats = {};
    for (const [key, rawValue] of Object.entries(r.stats || {})) {
      if (rawValue == null || rawValue === '') { stats[key] = null; continue; }
      const numericValue = Number(rawValue);
      stats[key] = Number.isFinite(numericValue) ? numericValue : null;
    }
    for (const [pickProp, nflCol] of Object.entries(STAT_MAP)) {
      if (r[nflCol] == null || stats[pickProp] != null || r[nflCol] === '') continue;
      const value = Number(r[nflCol]);
      if (Number.isFinite(value)) stats[pickProp] = value;
    }
    // Derived totals are only valid when every component is explicitly present.
    // Missing source fields remain unknown; they are never silently treated as zero.
    const numberIfPresent = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
      ? Number(value) : null;
    const deriveSum = (key, components) => {
      if (stats[key] != null) return;
      const values = components.map(numberIfPresent);
      if (values.every(value => value != null)) stats[key] = values.reduce((sum, value) => sum + value, 0);
    };
    deriveSum('anytime_td', [stats.rushing_tds, stats.receiving_tds]);
    deriveSum('fumble_recoveries', [r.fumble_recovery_own, r.fumble_recovery_opp]);
    deriveSum('fumbles_lost', [r.sack_fumbles_lost, r.rushing_fumbles_lost, r.receiving_fumbles_lost]);
    deriveSum('tackles_combined', [r.def_tackles_solo, r.def_tackle_assists]);
    deriveSum('return_yards', [r.punt_return_yards, r.kickoff_return_yards]);
    deriveSum('return_attempts', [r.punt_returns, r.kickoff_returns]);
    deriveSum('pass_rush_yards', [stats.passing_yards, stats.rushing_yards]);
    deriveSum('rush_rec_yards', [stats.rushing_yards, stats.receiving_yards]);
    return { ...r, stats };
  });
}
function normalizePbp(rows) {
  return rows.map(p => { if (p.runner_player_id == null && p.rusher_player_id != null) p.runner_player_id = p.rusher_player_id; return p; });
}
function cleanId(value) {
  return value == null ? null : String(value).trim() || null;
}

function buildPfrToGsis(players = []) {
  const map = new Map();
  const ambiguous = new Set();
  for (const player of players || []) {
    const pfrId = cleanId(player?.pfr_id);
    const gsisId = cleanId(player?.gsis_id);
    if (!pfrId || !gsisId || ambiguous.has(pfrId)) continue;
    const existing = map.get(pfrId);
    if (existing && existing !== gsisId) {
      map.delete(pfrId);
      ambiguous.add(pfrId);
    } else {
      map.set(pfrId, gsisId);
    }
  }
  return { map, ambiguous };
}

function normalizeSnaps(rows, players = []) {
  const { map: pfrToGsis, ambiguous: ambiguousPfrIds } = buildPfrToGsis(players);
  return rows.map(source => {
    const r = { ...source };
    const pfrId = cleanId(r.pfr_player_id || r.pfr_id);
    const directGsisId = cleanId(r.gsis_id || r.player_id);
    let gsisId = directGsisId;
    let identityMatchStatus = 'missing_player_id';

    if (directGsisId && pfrId) {
      if (ambiguousPfrIds.has(pfrId)) {
        identityMatchStatus = 'direct_gsis_id_ambiguous_pfr_reference';
      } else if (pfrToGsis.has(pfrId) && pfrToGsis.get(pfrId) !== directGsisId) {
        identityMatchStatus = 'pfr_gsis_conflict';
        gsisId = null;
        r.reported_gsis_id = directGsisId;
      } else if (pfrToGsis.has(pfrId)) {
        identityMatchStatus = 'direct_gsis_id_confirmed';
      } else {
        identityMatchStatus = 'direct_gsis_id_unverified_pfr_reference';
      }
    } else if (directGsisId) {
      identityMatchStatus = 'direct_gsis_id';
    } else if (pfrId && ambiguousPfrIds.has(pfrId)) {
      identityMatchStatus = 'ambiguous_pfr_id';
    } else if (pfrId && pfrToGsis.has(pfrId)) {
      gsisId = pfrToGsis.get(pfrId);
      identityMatchStatus = 'crosswalked_pfr_id';
    } else if (pfrId) {
      identityMatchStatus = 'unmatched_pfr_id';
    }

    if (gsisId) r.gsis_id = gsisId;
    else delete r.gsis_id;
    if (pfrId) r.pfr_id = pfrId;
    r.identity_match_status = identityMatchStatus;

    if (r.position) r.position = normalizePosition(r.position);
    if (r.snap_share == null) {
      const position = String(r.position || '').toUpperCase();
      const share = ['DL','LB','DB'].includes(position)
        ? r.defense_pct
        : ['K','P'].includes(position)
          ? r.st_pct
          : r.offense_pct;
      r.snap_share = share ?? r.pct ?? null;
    }
    return r;
  });
}
function localEasternToIso(day, time) {
  if (!day || !time) return null;
  const clean = String(time).trim();
  const m = clean.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const target = new Date(`${day}T${m[1].padStart(2,'0')}:${m[2]}:${(m[3] || '00')}Z`);
  if (!Number.isFinite(target.getTime())) return null;
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' });
  const parts = fmt.formatToParts(target);
  const tz = parts.find(p => p.type === 'timeZoneName')?.value || 'GMT-5';
  const off = tz.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!off) return new Date(target.getTime() + 5 * 3600000).toISOString();
  const mins = (Number(off[2]) * 60 + Number(off[3] || 0)) * (off[1] === '+' ? 1 : -1);
  return new Date(target.getTime() - mins * 60000).toISOString();
}
function normalizeSchedules(rows) {
  return rows.map(g => {
    if (g.kickoff_iso == null) g.kickoff_iso = g.kickoff || localEasternToIso(g.gameday, g.gametime);
    if (g.season_type == null) g.season_type = g.game_type;
    if (g.week != null) g.week = Number(g.week);
    if (g.spread_line != null) g.spread_line = Number(g.spread_line);
    return g;
  });
}
function normalizeRosters({ rosters, depthCharts, week, kickoffIso }) {
  const cutoff = kickoffIso ? new Date(kickoffIso).getTime() : Date.now();
  const byPlayer = new Map();
  for (const d of depthCharts) {
    if (d.week != null && Number(d.week) !== week) continue;
    const t = d.dt ? new Date(d.dt).getTime() : 0;
    // 2025+ nflverse depth charts use player_gsis_id/pos_abb/pos_rank
    // and timestamped daily snapshots; older releases use gsis_id/position/depth_team.
    const id = d.gsis_id || d.player_gsis_id;
    const position = normalizePosition(d.position || d.pos_abb);
    if (t > cutoff || !id || !position) continue;
    const team = String(d.team || d.club_code || '').toUpperCase();
    const key = `${id}|${position}|${team}`;
    const prev = byPlayer.get(key);
    if (!prev || t > prev._t) byPlayer.set(key, { _t: t, ...d, gsis_id: id, position, team, depth_team: d.depth_team ?? d.pos_rank });
  }
  return rosters.map(r => {
    if (r.week != null) r.week = Number(r.week);
    if (r.season != null) r.season = Number(r.season);
    if (r.team == null) r.team = r.club || r.team_abbr || r.team_abbrv || r.tid || null;
    if (r.position) r.position = normalizePosition(r.position);
    if (r.full_name == null) r.full_name = r.player_name || r.name || r.gsis_id || null;
    if (r.depth_rank != null) return r;
    const match = byPlayer.get(`${r.gsis_id}|${r.position}|${String(r.team || '').toUpperCase()}`);
    const rank = match ? Number(match.depth_team) : null;
    return { ...r, depth_rank: Number.isFinite(rank) ? rank : null };
  });
}
function normalizeRostersForGames({ rosters = [], depthCharts = [], schedules = [] }) {
  // Normalize roster identity/team/position once, then select timestamped
  // 2026 depth-chart snapshots independently for each game's kickoff.
  const baseRosters = normalizeRosters({ rosters, depthCharts: [] });
  const rostersByWeekTeam = new Map();
  for (const row of baseRosters) {
    const key = Number(row.week) + '|' + String(row.team || '').toUpperCase();
    if (!rostersByWeekTeam.has(key)) rostersByWeekTeam.set(key, []);
    rostersByWeekTeam.get(key).push(row);
  }
  const chartsByTeam = new Map();
  for (const row of depthCharts) {
    const team = String(row.team || row.club_code || '').toUpperCase();
    if (!team) continue;
    if (!chartsByTeam.has(team)) chartsByTeam.set(team, []);
    chartsByTeam.get(team).push(row);
  }
  const byGame = {};
  for (const game of schedules) {
    if (!game?.game_id || !game.home_team || !game.away_team) continue;
    const teams = [String(game.home_team).toUpperCase(), String(game.away_team).toUpperCase()];
    const gameRosters = teams.flatMap(team =>
      rostersByWeekTeam.get(Number(game.week) + '|' + team) || []);
    const gameCharts = teams.flatMap(team => chartsByTeam.get(team) || []);
    byGame[String(game.game_id)] = normalizeRosters({
      rosters: gameRosters, depthCharts: gameCharts,
      week: Number(game.week), kickoffIso: game.kickoff_iso || game.kickoff,
    });
  }
  return byGame;
}

function loadAll({ stats_player, pbp, snap_counts, schedules, weekly_rosters, depth_charts, players = [], week, kickoffIso }) {
  return { stats_player: normalizeStats(stats_player), pbp: normalizePbp(pbp), snap_counts: normalizeSnaps(snap_counts, players), schedules: normalizeSchedules(schedules), weekly_rosters: normalizeRosters({ rosters: weekly_rosters, depthCharts: depth_charts, week, kickoffIso }) };
}
module.exports = { loadAll, normalizeStats, normalizePbp, normalizeSnaps, normalizeSchedules, normalizeRosters, normalizeRostersForGames, buildPfrToGsis, STAT_MAP };
