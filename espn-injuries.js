'use strict';

const SOURCE_URL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries';
const TEAM_ABBREVIATIONS = [
  'ARI','ATL','BAL','BUF','CAR','CHI','CIN','CLE','DAL','DEN','DET','GB',
  'HOU','IND','JAX','KC','LAC','LAR','LV','MIA','MIN','NE','NO','NYG',
  'NYJ','PHI','PIT','SEA','SF','TB','TEN','WSH',
];
const TEAM_ID_TO_ABBR = {
  '1':'ATL','2':'BUF','3':'CHI','4':'CIN','5':'CLE','6':'DAL','7':'DEN','8':'DET',
  '9':'GB','10':'TEN','11':'IND','12':'KC','13':'LV','14':'LAR','15':'MIA',
  '16':'MIN','17':'NE','18':'NO','19':'NYG','20':'NYJ','21':'PHI','22':'ARI',
  '23':'PIT','24':'LAC','25':'SF','26':'SEA','27':'TB','28':'WSH','29':'CAR',
  '30':'JAX','33':'BAL','34':'HOU',
};
const TEAM_ALIASES = { SD:'LAC', LA:'LAR', OAK:'LV', JAC:'JAX', WSH:'WSH' };

function canonicalTeam(value) {
  const team = String(value || '').trim().toUpperCase();
  return TEAM_ALIASES[team] || team;
}
function normalizeName(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\b(jr|sr|ii|iii|iv)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function classifyStatus(value) {
  const status = String(value || '').toLowerCase().replace(/[ _-]+/g, ' ').trim();
  if (['out','inactive'].includes(status)) return 'out';
  if (['ir','injured reserve','injured list','il','pup','reserve injured'].includes(status)) return 'injured_reserve';
  if (['questionable','q'].includes(status)) return 'questionable';
  if (['doubtful','d'].includes(status)) return 'doubtful';
  if (['day to day','day-to-day','dd'].includes(status)) return 'day_to_day';
  if (['active','available','probable'].includes(status)) return 'active';
  return status ? 'other' : 'unknown';
}
function normalizeInjuriesPayload(payload, { fetchedAt = new Date().toISOString(), season = 2026 } = {}) {
  if (!payload || !Array.isArray(payload.injuries)) throw new Error('ESPN injury feed is missing its injuries array.');
  const feedSeason = Number(payload.season?.year);
  if (feedSeason !== Number(season)) throw new Error(`ESPN injury feed season mismatch: expected ${season}, received ${feedSeason || 'unknown'}.`);
  const feedTimestamp = payload.timestamp || null;
  if (!feedTimestamp || !Number.isFinite(Date.parse(feedTimestamp))) throw new Error('ESPN injury feed has no valid source timestamp.');
  const listedTeams = payload.injuries.map(teamRow => {
    const rawInjuries = Array.isArray(teamRow.injuries) ? teamRow.injuries : [];
    const firstTeam = rawInjuries.find(row => row.athlete?.team?.abbreviation)?.athlete?.team;
    const abbreviation = canonicalTeam(teamRow.abbreviation || firstTeam?.abbreviation || TEAM_ID_TO_ABBR[String(teamRow.id)] || '');
    if (!abbreviation) throw new Error(`ESPN injury feed team has no recognized abbreviation: ${teamRow.displayName || teamRow.id || 'unknown'}.`);
    const injuries = rawInjuries.map(row => {
      const athlete = row.athlete || {};
      const status = String(row.status || row.status?.name || '').trim();
      const athleteId = athlete.id ?? row.athleteId;
      return {
        athleteId: athleteId == null ? null : String(athleteId),
        team: canonicalTeam(athlete.team?.abbreviation || abbreviation),
        name: athlete.displayName || [athlete.firstName, athlete.lastName].filter(Boolean).join(' ') || null,
        position: athlete.position?.abbreviation || athlete.position?.name || null,
        status,
        statusCategory: classifyStatus(status),
        injuryType: row.type?.description || row.details?.type || row.details?.displayName || null,
        injuryDetails: row.details || null,
        noteDate: row.date || null,
        shortComment: row.shortComment || null,
        longComment: row.longComment || null,
        playerUrl: (athlete.links || []).find(link => (link.rel || []).includes('playercard'))?.href || null,
      };
    }).filter(row => row.athleteId || row.name);
    return {
      teamId: String(teamRow.id || ''),
      abbreviation,
      displayName: teamRow.displayName || teamRow.name || abbreviation,
      count: injuries.length,
      injuries,
      coverageStatus: injuries.length ? 'injury_entries_reported' : 'no_reported_injury_entries',
    };
  });
  const unknownTeams = listedTeams.filter(row => !TEAM_ABBREVIATIONS.includes(row.abbreviation));
  if (unknownTeams.length) throw new Error('ESPN injury feed returned unknown NFL team abbreviations: ' + unknownTeams.map(row => row.abbreviation).join(', '));
  const seenTeams = new Set();
  for (const row of listedTeams) {
    if (seenTeams.has(row.abbreviation)) throw new Error('ESPN injury feed contains duplicate team coverage: ' + row.abbreviation);
    seenTeams.add(row.abbreviation);
    for (const injury of row.injuries) {
      if (injury.team !== row.abbreviation) throw new Error('ESPN injury athlete team conflicts with its containing team record: ' + injury.name);
    }
  }
  if (seenTeams.size !== TEAM_ABBREVIATIONS.length ||
      TEAM_ABBREVIATIONS.some(team => !seenTeams.has(team))) {
    throw new Error('ESPN injury feed is missing one or more NFL team coverage records; refusing to infer empty teams.');
  }
  const teams = TEAM_ABBREVIATIONS.map(abbreviation => listedTeams.find(row => row.abbreviation === abbreviation));
  return {
    source: 'ESPN NFL injuries API',
    sourceUrl: SOURCE_URL,
    season: feedSeason,
    feedTimestamp: new Date(feedTimestamp).toISOString(),
    fetchedAt: new Date(fetchedAt).toISOString(),
    teamCount: teams.length,
    injuryCount: teams.reduce((sum, team) => sum + team.injuries.length, 0),
    teams,
  };
}
function validateFinalAvailabilityFeed(feed, { targetWeek, kickoffIso, now = Date.now(), maxAgeHours = 1 } = {}) {
  if (!feed || feed.source !== 'ESPN NFL injuries API' || feed.sourceUrl !== SOURCE_URL) {
    throw new Error('Final availability requires the exact ESPN NFL injuries API source identity.');
  }
  if (!Number.isInteger(Number(feed.season)) || Number(feed.season) !== 2026) {
    throw new Error('Final availability ESPN injury feed season is missing or incorrect.');
  }
  if (!Number.isInteger(Number(targetWeek)) || Number(targetWeek) < 1 || Number(targetWeek) > 22) {
    throw new Error('Final availability target week is missing or invalid.');
  }
  const kickoffAt = Date.parse(kickoffIso || '');
  if (!Number.isFinite(kickoffAt)) throw new Error('Final availability target kickoff is missing or invalid.');
  const nowAt = Number(now);
  if (!Number.isFinite(nowAt)) throw new Error('Final availability validation clock is invalid.');
  const checkTimestamp = (label, value) => {
    const at = Date.parse(value || '');
    if (!Number.isFinite(at)) throw new Error(`ESPN ${label} timestamp is missing or invalid.`);
    if (at > nowAt + 60000) throw new Error(`ESPN ${label} timestamp is in the future.`);
    if (at >= kickoffAt) throw new Error(`ESPN ${label} timestamp is at or after target kickoff.`);
    if (nowAt - at > maxAgeHours * 3600000) throw new Error(`ESPN ${label} timestamp is stale (older than ${maxAgeHours} hours).`);
    return new Date(at).toISOString();
  };
  const feedTimestamp = checkTimestamp('feed', feed.feedTimestamp);
  const fetchedAt = checkTimestamp('fetch', feed.fetchedAt);
  const teams = Array.isArray(feed.teams) ? feed.teams : [];
  if (Number(feed.teamCount) !== TEAM_ABBREVIATIONS.length || teams.length !== TEAM_ABBREVIATIONS.length) {
    throw new Error('ESPN injury feed does not provide complete 32-team league coverage.');
  }
  const seen = new Set();
  let countedInjuries = 0;
  for (const row of teams) {
    const team = canonicalTeam(row?.abbreviation);
    if (!TEAM_ABBREVIATIONS.includes(team)) throw new Error('ESPN injury feed contains an unknown or missing team identity.');
    if (seen.has(team)) throw new Error(`ESPN injury feed contains duplicate team coverage for ${team}.`);
    if (!Array.isArray(row.injuries)) throw new Error(`ESPN injury feed team ${team} has no validated injury-entry array.`);
    for (const injury of row.injuries) {
      if (canonicalTeam(injury?.team) !== team) throw new Error(`ESPN injury entry has missing or conflicting team identity for ${team}.`);
      countedInjuries++;
    }
    seen.add(team);
  }
  if (seen.size !== TEAM_ABBREVIATIONS.length || TEAM_ABBREVIATIONS.some(team => !seen.has(team))) {
    throw new Error('ESPN injury feed is missing one or more NFL team coverage records.');
  }
  if (Number(feed.injuryCount) !== countedInjuries) throw new Error('ESPN injury feed injury count does not match its team entries.');
  return {
    ok: true, validated: true, source: feed.source, url: feed.sourceUrl,
    season: Number(feed.season), targetWeek: Number(targetWeek),
    feedTimestamp, fetchedAt, teamCount: teams.length,
    injuryCount: Number(feed.injuryCount), coverage: 'all_32_nfl_teams',
    freshnessLimitHours: maxAgeHours,
  };
}

function findPlayerInjury({ feed, team, name, espnId, kickoffIso } = {}) {
  const teamCode = canonicalTeam(team);
  const feedAt = Date.parse(feed?.feedTimestamp || '');
  const kickoffAt = Date.parse(kickoffIso || '');
  if (Number.isFinite(feedAt) && Number.isFinite(kickoffAt) && feedAt >= kickoffAt) {
    return { status: 'post_kickoff_feed', match: 'none', team: teamCode, injury: null };
  }
  const teamRow = (feed?.teams || []).find(row => canonicalTeam(row.abbreviation) === teamCode);
  if (!teamRow) return { status: 'not_covered', match: 'none', team: teamCode, injury: null };
  const rows = teamRow.injuries || [];
  if (espnId != null && String(espnId).trim()) {
    const byId = rows.filter(row => String(row.athleteId) === String(espnId));
    if (byId.length === 1) return { status: 'matched', match: 'espn_id', team: teamCode, injury: byId[0] };
    if (byId.length > 1) return { status: 'ambiguous', match: 'espn_id', team: teamCode, injury: null };
  }
  const target = normalizeName(name);
  if (!target) return { status: 'not_listed', match: 'none', team: teamCode, injury: null };
  const byName = rows.filter(row => normalizeName(row.name) === target);
  if (byName.length === 1) return { status: 'matched', match: 'unique_name_and_team', team: teamCode, injury: byName[0] };
  if (byName.length > 1) return { status: 'ambiguous', match: 'name_and_team', team: teamCode, injury: null };
  return { status: 'not_listed', match: 'none', injury: null };
}
function verifyFinalPlayerIdentity({ player, espnMatch } = {}) {
  const gsisId = String(player?.gsis_id || '');
  const identity = player?.independentIdentity || player?.identityEvidence || null;
  const espnId = String(identity?.espnId || '');
  const team = canonicalTeam(player?.team || player?.club);
  const name = normalizeName(player?.full_name || player?.display_name || player?.name);
  const injury = espnMatch?.injury;
  let nflUrl = null, espnUrl = null, gsisUrl = null;
  try { nflUrl = new URL(identity?.sources?.nfl?.url || ''); } catch {}
  try { espnUrl = new URL(identity?.sources?.espn?.url || ''); } catch {}
  try { gsisUrl = new URL(identity?.sources?.gsis?.provenance?.url || ''); } catch {}
  if (!gsisId || identity?.status !== 'verified' ||
      identity?.matchedBy !== 'exact_normalized_name_date_of_birth_and_team' ||
      !/^\\d{4}-\\d{2}-\\d{2}$/.test(String(identity?.dateOfBirth || '')) ||
      String(identity?.gsisId || '') !== gsisId || !espnId ||
      String(identity?.espnId || '') !== espnId ||
      canonicalTeam(identity?.team) !== team || normalizeName(identity?.name) !== name ||
      nflUrl?.protocol !== 'https:' || !['nfl.com','www.nfl.com'].includes(nflUrl.hostname) ||
      !/^\\/players\\/[^/]+\\/?$/i.test(nflUrl.pathname) ||
      espnUrl?.protocol !== 'https:' || espnUrl.hostname !== 'site.api.espn.com' ||
      gsisUrl?.protocol !== 'https:' ||
      espnMatch?.status !== 'matched' || espnMatch?.match !== 'espn_id' ||
      canonicalTeam(espnMatch?.team) !== team || canonicalTeam(injury?.team) !== team ||
      String(injury?.athleteId || '') !== espnId || normalizeName(injury?.name) !== name) {
    return { verified: false, reason: 'missing_or_conflicting_independent_player_identity',
      gsisId: gsisId || null, espnId: espnId || null, team: team || null };
  }
  return { verified: true, gsisId, espnId, team, normalizedName: name,
    source: 'NFL.com profile, ESPN roster, GSIS name-DOB-team identity proof, and ESPN injury-feed athlete ID' };
}

async function fetchFeed({ fetchImpl = fetch, now = () => new Date(), season = Number(process.env.NFL_SEASON || 2026) } = {}) {
  const url = SOURCE_URL;
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(20000),
    headers: { 'User-Agent': 'GridironEdge/1.0 (ESPN injury source ingestion)', Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('ESPN injury feed HTTP ' + response.status);
  const payload = await response.json();
  return normalizeInjuriesPayload(payload, { fetchedAt: now().toISOString(), season });
}
async function main() {
  const fs = require('fs');
  const path = require('path');
  const dataDir = path.join(__dirname, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const feed = await fetchFeed();
  const file = path.join(dataDir, 'espn_injuries.json');
  fs.writeFileSync(file, JSON.stringify(feed));
  const manifestPath = path.join(dataDir, 'manifest.json');
  let manifest = { season: feed.season, sources: {}, ok: true };
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch (_) {}
  manifest.sources = manifest.sources || {};
  manifest.sources.espn_injuries = {
    rows: feed.injuryCount, teams: feed.teamCount, bytes: fs.statSync(file).size,
    url: feed.sourceUrl, fetchedAt: feed.fetchedAt, feedTimestamp: feed.feedTimestamp,
  };
  manifest.finishedAt = new Date().toISOString();
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`ESPN injury feed: ${feed.teamCount} teams, ${feed.injuryCount} listed players, feed timestamp ${feed.feedTimestamp}.`);
}
if (require.main === module) main().catch(error => { console.error('ESPN injury refresh failed:', error); process.exitCode = 1; });
module.exports = { SOURCE_URL, TEAM_ABBREVIATIONS, canonicalTeam, normalizeName, classifyStatus, normalizeInjuriesPayload, validateFinalAvailabilityFeed, findPlayerInjury, verifyFinalPlayerIdentity, fetchFeed };
