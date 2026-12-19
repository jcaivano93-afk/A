'use strict';

const crypto = require('crypto');
const ESPN = require('./espn-injuries');
const Identity = require('./independent-player-identity');
const NFLProfiles = require('./nfl-player-profiles');

const TEAMS_URL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams';
const ROSTER_URL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams';
const SOURCE = 'ESPN NFL team roster API';
const ROSTER_WINDOW_MS = 90 * 60 * 1000;

function normalizeTeamDirectory(payload, { season } = {}) {
  const league = payload?.sports?.find(s => String(s.id) === '20')?.leagues?.find(l => l.abbreviation === 'NFL');
  if (!league || Number(league.season?.year) !== Number(season)) throw new Error('ESPN team directory is missing or has the wrong NFL season.');
  const listed = (league.teams || []).map(item => item?.team).filter(Boolean);
  const expected = ESPN.TEAM_ABBREVIATIONS;
  if (listed.length !== expected.length) throw new Error('ESPN team directory does not contain exactly 32 NFL teams.');
  const byAbbreviation = new Map(), ids = new Set();
  for (const team of listed) {
    const abbreviation = ESPN.canonicalTeam(team.abbreviation), id = String(team.id || '');
    if (!expected.includes(abbreviation) || !id || byAbbreviation.has(abbreviation) || ids.has(id)) {
      throw new Error('ESPN team directory contains missing, duplicate, or conflicting team identity.');
    }
    byAbbreviation.set(abbreviation, { id, abbreviation, name: String(team.displayName || team.name || '') });
    ids.add(id);
  }
  if (expected.some(team => !byAbbreviation.has(team))) throw new Error('ESPN team directory is missing one or more NFL teams.');
  return { season: Number(season), teams: expected.map(team => byAbbreviation.get(team)) };
}

function normalizeTeamRoster(payload, { team, teamId, season, week, kickoffIso, fetchedAt, sourceUrl } = {}) {
  const teamCode = ESPN.canonicalTeam(team), kickoffAt = Date.parse(kickoffIso || '');
  const sourceAt = Date.parse(payload?.timestamp || ''), fetched = Date.parse(fetchedAt || '');
  if (payload?.status !== 'success' || !Number.isFinite(kickoffAt) || !Number.isFinite(sourceAt) ||
      !Number.isFinite(fetched) || sourceAt > fetched + 60000 || fetched >= kickoffAt || sourceAt >= kickoffAt ||
      kickoffAt - fetched > ROSTER_WINDOW_MS || kickoffAt - sourceAt > ROSTER_WINDOW_MS) {
    throw new Error('ESPN team roster has invalid, stale, or post-kickoff source timestamps.');
  }
  if (Number(payload?.season?.year) !== Number(season)) throw new Error('ESPN team roster season does not match the target game.');
  if (String(payload?.team?.id || '') !== String(teamId) || ESPN.canonicalTeam(payload?.team?.abbreviation) !== teamCode) {
    throw new Error('ESPN team roster identity does not match the requested team.');
  }
  if (!Array.isArray(payload.athletes) || !payload.athletes.length) throw new Error('ESPN team roster is missing its athlete groups.');

  const seenEspn = new Set(), rows = [];
  for (const group of payload.athletes) {
    if (!Array.isArray(group?.items)) throw new Error('ESPN team roster contains a malformed athlete group.');
    for (const athlete of group.items) {
      const espnId = String(athlete?.id || '').trim();
      const fullName = String(athlete?.fullName || athlete?.displayName || '').trim();
      if (!espnId || !fullName || seenEspn.has(espnId)) throw new Error('ESPN team roster contains missing or duplicate athlete identity.');
      seenEspn.add(espnId);
      const activeGroup = ['offense', 'defense', 'specialTeam'].includes(String(group.position || ''));
      const statusType = String(athlete?.status?.type || '').toLowerCase();
      const statusName = String(athlete?.status?.name || '').toLowerCase();
      const status = activeGroup && (statusType === 'active' || statusName === 'active') ? 'ACT'
        : group.position === 'practiceSquad' ? 'PRA' : group.position === 'suspended' ? 'SUS' : 'INA';
      rows.push({
        season: Number(season), week: Number(week), team: teamCode, gsis_id: null,
        espn_id: espnId, full_name: fullName, dateOfBirth: athlete?.dateOfBirth || null,
        position: athlete?.position?.abbreviation || null, status, rosterGroup: String(group.position || 'unknown'),
        identityMappingStatus: 'unresolved_independent_identity',
        source: SOURCE, sourceUrl, sourceTimestamp: payload.timestamp, fetchedAt,
        sourceTeamId: String(teamId), sourceTeam: teamCode,
      });
    }
  }
  if (!rows.length || !rows.some(row => row.status === 'ACT')) throw new Error('ESPN team roster has no validated active-roster players.');
  return rows;
}

function unresolvedIdentity(gsisId, reason, extra = {}) {
  return { status: 'unresolved', eligible: false, reason, gsisId: String(gsisId || '') || null, ...extra };
}

async function fetchGameRosters({ game, fetchImpl = fetch, now = () => new Date(), playersByGsis = {},
  targetPlayer = null, gsisSource = null } = {}) {
  const season = Number(game?.season), week = Number(game?.week), kickoffIso = game?.kickoff_iso || game?.kickoffIso;
  const kickoffAt = Date.parse(kickoffIso || '');
  if (!Number.isInteger(season) || !Number.isInteger(week) || !Number.isFinite(kickoffAt)) {
    throw new Error('Target game season, week, and kickoff are required for ESPN roster refresh.');
  }
  const directoryResponse = await fetchImpl(TEAMS_URL, { signal: AbortSignal.timeout(15000) });
  if (!directoryResponse.ok) throw new Error('ESPN team directory HTTP ' + directoryResponse.status + '.');
  const directoryBytes = Buffer.from(await directoryResponse.arrayBuffer()), directoryPayload = JSON.parse(directoryBytes.toString('utf8'));
  const directoryFetchedAt = now().toISOString(), directoryAt = Date.parse(directoryFetchedAt);
  if (!Number.isFinite(directoryAt) || directoryAt >= kickoffAt || kickoffAt - directoryAt > ROSTER_WINDOW_MS) {
    throw new Error('ESPN team directory timestamp is stale or outside the pre-kickoff verification window.');
  }
  const directory = normalizeTeamDirectory(directoryPayload, { season });
  const targetTeams = [ESPN.canonicalTeam(game.home_team || game.homeTeam), ESPN.canonicalTeam(game.away_team || game.awayTeam)];
  if (!targetTeams[0] || !targetTeams[1] || targetTeams[0] === targetTeams[1]) throw new Error('Target game has invalid or duplicate team identities.');
  const directoryMap = new Map(directory.teams.map(team => [team.abbreviation, team]));
  const rosterRows = [], teamSources = [];
  for (const team of targetTeams) {
    const entry = directoryMap.get(team), sourceUrl = ROSTER_URL + '/' + entry.id + '/roster?limit=500';
    const response = await fetchImpl(sourceUrl, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('ESPN ' + team + ' roster HTTP ' + response.status + '.');
    const bytes = Buffer.from(await response.arrayBuffer()), payload = JSON.parse(bytes.toString('utf8'));
    const fetchedAt = now().toISOString();
    const rows = normalizeTeamRoster(payload, { team, teamId: entry.id, season, week, kickoffIso, fetchedAt, sourceUrl });
    rosterRows.push(...rows);
    teamSources.push({ source: SOURCE, team, teamId: entry.id, url: sourceUrl,
      sourceTimestamp: payload.timestamp, fetchedAt, season: Number(payload.season.year),
      rosterCount: rows.length, activeRosterCount: rows.filter(row => row.status === 'ACT').length,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length });
  }

  let identityEvidence = unresolvedIdentity(targetPlayer?.gsis_id, 'target_player_not_supplied');
  if (targetPlayer?.gsis_id) {
    const gsisId = String(targetPlayer.gsis_id), gsisRecord = playersByGsis?.[gsisId];
    if (!gsisRecord) identityEvidence = unresolvedIdentity(gsisId, 'missing_gsis_registry_record');
    else {
      const targetTeam = ESPN.canonicalTeam(targetPlayer.team || gsisRecord.latest_team || gsisRecord.team || gsisRecord.club);
      const entry = directoryMap.get(targetTeam);
      if (!entry || !targetTeams.includes(targetTeam)) identityEvidence = unresolvedIdentity(gsisId, 'gsis_team_outside_target_game');
      else {
        try {
          const gsisWithProvenance = { ...gsisRecord, gsis_id: gsisId,
            source: { source: 'existing GSIS player registry', url: gsisSource?.url || null,
              fetchedAt: gsisSource?.fetchedAt || null, rows: gsisSource?.rows || null } };
          const nflProfile = await NFLProfiles.fetchNflPlayerProfile({
            team: targetTeam, teamName: entry.name,
            playerName: gsisRecord.display_name || gsisRecord.full_name || gsisRecord.name || targetPlayer.full_name || targetPlayer.name,
            fetchImpl, now,
          });
          identityEvidence = Identity.resolveIndependentPlayerIdentity({
            gsisId, gsisRecords: [gsisWithProvenance], nflProfiles: [nflProfile],
            espnRosterRows: rosterRows.filter(row => row.team === targetTeam),
          });
          const nflRosterAt = Date.parse(nflProfile.rosterFetchedAt || ''), nflProfileAt = Date.parse(nflProfile.fetchedAt || '');
          if (identityEvidence.status === 'verified' &&
              (!Number.isFinite(nflRosterAt) || !Number.isFinite(nflProfileAt) ||
               nflRosterAt >= kickoffAt || nflProfileAt >= kickoffAt ||
               kickoffAt - nflRosterAt > ROSTER_WINDOW_MS || kickoffAt - nflProfileAt > ROSTER_WINDOW_MS)) {
            identityEvidence = unresolvedIdentity(gsisId, 'nfl_profile_source_stale_or_post_kickoff');
          }
          if (identityEvidence.status === 'verified') {
            const matches = rosterRows.filter(row => row.team === targetTeam && row.espn_id === identityEvidence.espnId);
            if (matches.length !== 1) identityEvidence = unresolvedIdentity(gsisId, 'espn_roster_identity_not_unique');
            else {
              matches[0].gsis_id = gsisId;
              matches[0].identityMappingStatus = 'verified_independent_name_dob_team';
              matches[0].identityEvidence = identityEvidence;
            }
          }
          identityEvidence.nflRoster = { url: nflProfile.rosterUrl, fetchedAt: nflProfile.rosterFetchedAt,
            sha256: nflProfile.rosterSha256, bytes: nflProfile.rosterBytes };
          identityEvidence.nflProfile = { url: nflProfile.sourceUrl, fetchedAt: nflProfile.fetchedAt,
            sha256: nflProfile.profileSha256, bytes: nflProfile.profileBytes };
        } catch (error) {
          identityEvidence = unresolvedIdentity(gsisId, 'nfl_profile_fetch_or_parse_failed', { detail: String(error.message || error) });
        }
      }
    }
  }

  console.log('INDEPENDENT_PLAYER_IDENTITY ' + JSON.stringify({
    gsisId: identityEvidence.gsisId || targetPlayer?.gsis_id || null,
    team: targetPlayer?.team || null,
    status: identityEvidence.status,
    eligible: identityEvidence.eligible === true,
    reason: identityEvidence.reason || null,
    detail: identityEvidence.detail || null,
    nflRoster: identityEvidence.nflRoster || null,
    nflProfile: identityEvidence.nflProfile || null,
    espnRosterSource: teamSources.find(source => source.team === ESPN.canonicalTeam(targetPlayer?.team))?.url || null,
    verifiedEspnId: identityEvidence.status === 'verified' ? identityEvidence.espnId : null,
  }));
  const sourceRefresh = {
    ok: true, validated: true, source: SOURCE, teamsUrl: TEAMS_URL,
    directoryFetchedAt, directorySha256: crypto.createHash('sha256').update(directoryBytes).digest('hex'),
    directoryBytes: directoryBytes.length, season, teamCount: directory.teams.length,
    targetTeams, teamSources, rosterCount: rosterRows.length,
    freshnessWindowMinutes: ROSTER_WINDOW_MS / 60000, independentIdentity: identityEvidence,
  };
  return { rows: rosterRows, sourceRefresh, identityEvidence };
}

module.exports = { TEAMS_URL, ROSTER_URL, SOURCE, ROSTER_WINDOW_MS,
  normalizeTeamDirectory, normalizeTeamRoster, fetchGameRosters };
