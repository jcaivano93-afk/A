'use strict';

const crypto = require('crypto');
const SourceRegistry = require('./source-registry');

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
function normalizeInjuriesPayload(payload, { fetchedAt = new Date().toISOString(), season = 2026, contentFetched = false, sourceContentSha256 = null } = {}) {
  if (!payload || !Array.isArray(payload.injuries)) throw new Error('ESPN injury feed is missing its injuries array.');
  const feedSeason = Number(payload.season?.year);
  if (feedSeason !== Number(season)) throw new Error(`ESPN injury feed season mismatch: expected ${season}, received ${feedSeason || 'unknown'}.`);
  const feedTimestamp = payload.timestamp || null;
  if (!Number.isFinite(SourceRegistry.parseIsoTimestamp(feedTimestamp))) throw new Error('ESPN injury feed has no valid source timestamp.');
  if (contentFetched !== true || !SourceRegistry.validHash(sourceContentSha256)) {
    throw new Error('ESPN injury feed has no verified original-source content artifact.');
  }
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
  const byAbbreviation = new Map(listedTeams.map(row => [row.abbreviation, row]));
  const unknownTeams = listedTeams.filter(row => !TEAM_ABBREVIATIONS.includes(row.abbreviation));
  if (unknownTeams.length) throw new Error('ESPN injury feed returned unknown NFL team abbreviations: ' + unknownTeams.map(row => row.abbreviation).join(', '));
  const teams = TEAM_ABBREVIATIONS.map(abbreviation => byAbbreviation.get(abbreviation) || ({
    teamId: Object.keys(TEAM_ID_TO_ABBR).find(id => TEAM_ID_TO_ABBR[id] === abbreviation) || '',
    abbreviation, displayName: abbreviation, count: 0, injuries: [],
    coverageStatus: 'no_reported_injury_entries',
  }));
  return {
    source: 'ESPN NFL injuries API',
    sourceUrl: SOURCE_URL,
    season: feedSeason,
    feedTimestamp: new Date(feedTimestamp).toISOString(),
    fetchedAt: new Date(fetchedAt).toISOString(),
    contentFetched: true,
    contentSha256: sourceContentSha256,
    teamCount: teams.length,
    injuryCount: teams.reduce((sum, team) => sum + team.injuries.length, 0),
    teams,
  };
}
function findPlayerInjury({ feed, team, name, espnId, kickoffIso } = {}) {
  const hasKickoff = kickoffIso !== undefined && kickoffIso !== null && String(kickoffIso).trim() !== '';
  if (feed?.contentFetched !== true || !SourceRegistry.validHash(feed?.contentSha256)) {
    return { status: 'unverified_source_content', match: 'none', injury: null };
  }
  const provenance = SourceRegistry.normalizeEvidenceRecord({
    sourceId: 'espn', category: 'availability', sourceRole: 'corroboration',
    sourceUrl: feed?.sourceUrl || feed?.url || null,
    sourceTimestamp: feed?.feedTimestamp || null,
    retrievedAt: feed?.retrievedAt || feed?.fetchedAt || null,
    contentFetched: feed?.contentFetched === true,
    contentSha256: feed?.contentSha256 || null,
    rawValue: {
      season: feed?.season ?? null,
      feedTimestamp: feed?.feedTimestamp || null,
      injuryCount: feed?.injuryCount ?? null,
    },
  }, { kickoffIso: hasKickoff ? kickoffIso : null });
  const sourceEvidence = {
    sourceId: provenance.sourceId,
    sourceUrl: provenance.sourceUrl,
    sourceRole: provenance.sourceRole,
    sourceTimestamp: provenance.sourceTimestamp,
    retrievedAt: provenance.retrievedAt,
    sourceTimingStatus: provenance.sourceTimingStatus,
    sourcePrecedesRetrieval: provenance.sourcePrecedesRetrieval,
    availableAtCutoff: provenance.availableAtCutoff,
    verificationStatus: provenance.verificationStatus,
    contentSha256: provenance.contentSha256,
  };
  if (provenance.trustStatus !== 'trusted') {
    return { status: 'unverified_source_provenance', match: 'none', injury: null, sourceEvidence };
  }
  if (provenance.verificationStatus !== 'verified' || !provenance.contentFetched) {
    return { status: 'unverified_source_content', match: 'none', injury: null, sourceEvidence };
  }
  if (!Number.isFinite(SourceRegistry.parseIsoTimestamp(feed?.feedTimestamp))) {
    return { status: 'unverified_feed_timestamp', match: 'none', injury: null, sourceEvidence };
  }
  if (!provenance.sourcePrecedesRetrieval) {
    return { status: 'unverified_source_timing', match: 'none', injury: null, sourceEvidence };
  }
  if (hasKickoff && provenance.sourceTimingStatus === 'unverified_kickoff') {
    return { status: 'unverified_kickoff', match: 'none', injury: null, sourceEvidence };
  }
  if (hasKickoff && provenance.sourceTimingStatus === 'retrospective') {
    return { status: 'post_kickoff_feed', match: 'none', injury: null, sourceEvidence };
  }
  if (hasKickoff && !provenance.availableAtCutoff) {
    return { status: 'post_kickoff_retrieval', match: 'none', injury: null, sourceEvidence };
  }
  const timingStatus = hasKickoff ? 'verified_pregame' : 'unverified_kickoff';
  const teamCode = canonicalTeam(team);
  const teamRow = (feed?.teams || []).find(row => canonicalTeam(row.abbreviation) === teamCode);
  if (!teamRow) return { status: 'not_covered', match: 'none', injury: null, timingStatus, sourceEvidence };
  const rows = teamRow.injuries || [];
  if (espnId != null && String(espnId).trim()) {
    const byId = rows.filter(row => String(row.athleteId) === String(espnId));
    if (byId.length === 1) return { status: 'matched', match: 'espn_id', timingStatus, injury: byId[0], sourceEvidence };
    if (byId.length > 1) return { status: 'ambiguous', match: 'espn_id', injury: null, sourceEvidence };
  }
  const target = normalizeName(name);
  if (!target) return { status: 'not_listed', match: 'none', injury: null, timingStatus, sourceEvidence };
  const byName = rows.filter(row => normalizeName(row.name) === target);
  if (byName.length === 1) return { status: 'matched', match: 'unique_name_and_team', timingStatus, injury: byName[0], sourceEvidence };
  if (byName.length > 1) return { status: 'ambiguous', match: 'name_and_team', injury: null, sourceEvidence };
  return { status: 'not_listed', match: 'none', injury: null, timingStatus, sourceEvidence };
}
async function fetchFeed({ fetchImpl = fetch, now = () => new Date(), season = Number(process.env.NFL_SEASON || 2026) } = {}) {
  const url = SOURCE_URL;
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(20000),
    headers: { 'User-Agent': 'GridironEdge/1.0 (ESPN injury source ingestion)', Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('ESPN injury feed HTTP ' + response.status);
  const rawBytes = Buffer.from(await response.arrayBuffer());
  const rawContent = rawBytes.toString('utf8');
  let payload;
  try { payload = JSON.parse(rawContent); } catch (_) {
    throw new Error('ESPN injury feed returned invalid JSON.');
  }
  const sourceContentSha256 = crypto.createHash('sha256').update(rawBytes).digest('hex');
  return normalizeInjuriesPayload(payload, {
    fetchedAt: now().toISOString(), season, contentFetched: true, sourceContentSha256,
  });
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
    sourceId: 'espn', category: 'availability', sourceRole: 'corroboration',
    rows: feed.injuryCount, teams: feed.teamCount, bytes: fs.statSync(file).size,
    url: feed.sourceUrl, sourceTimestamp: feed.feedTimestamp, feedTimestamp: feed.feedTimestamp,
    fetchedAt: feed.fetchedAt, retrievedAt: feed.fetchedAt,
    contentFetched: feed.contentFetched, contentSha256: feed.contentSha256,
  };
  manifest.finishedAt = new Date().toISOString();
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`ESPN injury feed: ${feed.teamCount} teams, ${feed.injuryCount} listed players, feed timestamp ${feed.feedTimestamp}.`);
}
if (require.main === module) main().catch(error => { console.error('ESPN injury refresh failed:', error); process.exitCode = 1; });
module.exports = { SOURCE_URL, TEAM_ABBREVIATIONS, canonicalTeam, normalizeName, classifyStatus, normalizeInjuriesPayload, findPlayerInjury, fetchFeed };
