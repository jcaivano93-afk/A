'use strict';

function classifyGameStatus(game, { scoreboard = null, now = Date.now() } = {}) {
  const kickoffMs = Date.parse(game?.kickoff_iso || game?.kickoff || '');
  if (!Number.isFinite(kickoffMs)) return { status: 'unknown', label: 'Kickoff unavailable', source: 'schedule' };
  const home = String(game.home_team || game.home || '').toUpperCase();
  const away = String(game.away_team || game.away || '').toUpperCase();
  const events = Array.isArray(scoreboard?.events) ? scoreboard.events : [];
  const event = events.find(item => {
    const competitors = item.competitions?.[0]?.competitors || [];
    const teams = competitors.map(row => String(row.team?.abbreviation || '').toUpperCase());
    if (teams.length !== 2 || !teams.includes(home) || !teams.includes(away)) return false;
    const eventMs = Date.parse(item.date || '');
    return !Number.isFinite(eventMs) || Math.abs(eventMs - kickoffMs) <= 36 * 60 * 60 * 1000;
  });
  const state = event?.competitions?.[0]?.status?.type?.state || event?.status?.type?.state;
  if (state === 'post') return { status: 'completed', label: 'Final', source: 'ESPN scoreboard' };
  if (state === 'in') return { status: 'in_progress', label: 'In progress', source: 'ESPN scoreboard' };
  if (state === 'pre') return { status: 'upcoming', label: 'Upcoming', source: 'ESPN scoreboard' };
  if (kickoffMs > now) return { status: 'upcoming', label: 'Upcoming', source: 'scheduled kickoff' };
  return { status: 'past_kickoff', label: 'Past kickoff · status unavailable', source: 'scheduled kickoff only' };
}

module.exports = { classifyGameStatus };
