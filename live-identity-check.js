'use strict';
const fs = require('fs');
const path = require('path');
// This one-shot CI verifier must not arm the server's long-lived automation timers.
// Set VERCEL before importing server.js (and automation.js), which read it at module load.
process.env.VERCEL = process.env.VERCEL || '1';
const Identity = require('./independent-player-identity');
const Rosters = require('./espn-rosters');
const { initialize, STATE } = require('./server');

const WINDOW_MS = 90 * 60 * 1000;

async function main() {
  await initialize();
  const now = Date.now();
  const games = Object.values(STATE.SCHEDULE_BY_GAME || {})
    .filter(game => {
      const kickoff = Date.parse(game.kickoff_iso || '');
      return Number.isFinite(kickoff) && kickoff > now && kickoff - now <= WINDOW_MS;
    })
    .sort((a, b) => Date.parse(a.kickoff_iso) - Date.parse(b.kickoff_iso));
  if (!games.length) {
    throw new Error('No upcoming game is inside the 90-minute pre-kickoff identity verification window. Live identity was not exercised.');
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'manifest.json'), 'utf8'));
  const gsisSource = manifest.sources?.players;
  if (!gsisSource?.url || !gsisSource?.fetchedAt) {
    throw new Error('GSIS player registry source provenance is missing; live identity cannot be verified.');
  }

  for (const game of games) {
    const teamCodes = [game.home_team, game.away_team].map(Identity.canonicalTeam);
    const roster = STATE.WEEKLY_ROSTER_BY_GAME?.[game.game_id] || [];
    const candidates = roster
      .filter(row => teamCodes.includes(Identity.canonicalTeam(row.team)) && row.gsis_id)
      .map(row => {
        const gsisId = String(row.gsis_id);
        const record = STATE.PLAYERS_BY_GSIS?.[gsisId];
        const team = Identity.canonicalTeam(row.team);
        const name = record?.display_name || record?.full_name || record?.name || row.full_name;
        const dob = Identity.normalizeDob(record?.birth_date || record?.dateOfBirth || record?.birthDate);
        return { row, record, gsisId, team, name, dob };
      })
      .filter(item => item.record && item.name && item.dob &&
        Identity.canonicalTeam(item.record.latest_team || item.record.team || item.record.club) === item.team)
      .sort((a, b) => String(a.row.position || '').localeCompare(String(b.row.position || '')) ||
        a.gsisId.localeCompare(b.gsisId));

    if (!candidates.length) continue;
    const target = candidates[0];
    const result = await Rosters.fetchGameRosters({
      game, playersByGsis: STATE.PLAYERS_BY_GSIS,
      targetPlayer: { gsis_id: target.gsisId, team: target.team,
        full_name: target.name, name: target.name },
      gsisSource,
    });
    const evidence = result.identityEvidence || { status: 'unresolved', eligible: false,
      reason: 'identity_evidence_missing_from_roster_refresh' };
    const summary = {
      gameId: game.game_id, kickoffIso: game.kickoff_iso, gsisId: target.gsisId,
      player: target.name, team: target.team, status: evidence.status,
      eligible: evidence.eligible === true, reason: evidence.reason || null,
      nflRoster: evidence.nflRoster || null, nflProfile: evidence.nflProfile || null,
      espnId: evidence.status === 'verified' ? evidence.espnId : null,
      espnRosterSource: result.sourceRefresh?.teamSources?.find(source => source.team === target.team) || null,
    };
    console.log('LIVE_IDENTITY_SMOKE_RESULT ' + JSON.stringify(summary));
    if (evidence.status !== 'verified' || evidence.eligible !== true) {
      throw new Error('Live independent player identity remained unresolved; player stays held. See LIVE_IDENTITY_SMOKE_RESULT.');
    }
    console.log('LIVE_IDENTITY_SMOKE_VERIFIED ' + JSON.stringify({
      gameId: game.game_id, gsisId: target.gsisId, team: target.team,
      espnId: evidence.espnId, nflProfileUrl: evidence.nflProfile?.url || null,
    }));
    return;
  }
  throw new Error('Upcoming games exist inside the 90-minute window, but no player has a complete GSIS name/DOB/team record. Live identity was not exercised.');
}

main().catch(error => { console.error('Live identity verification failed:', error); process.exit(1); });
