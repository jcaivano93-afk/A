'use strict';

const ESPN = require('./espn-injuries');

const DEFAULT_MAX_AGE_MS = 60 * 60 * 1000;
const FUTURE_CLOCK_SKEW_MS = 60 * 1000;

function unknown(reason, source = null) {
  return { status: 'unknown', eligible: false, reason, source };
}
function normalizeName(value) {
  return ESPN.normalizeName(value);
}

/**
 * Validate the persisted ESPN injury feed for one frozen player and target game.
 * An omitted player is deliberately NOT treated as healthy: ESPN's injury endpoint
 * is an injury listing, not a complete active-player roster.
 */
function validateEspnFinalAvailability({ feed, manifestSource, player, game, now = Date.now(),
  maxAgeMs = DEFAULT_MAX_AGE_MS } = {}) {
  const nowMs = typeof now === 'number' ? now : Date.parse(now);
  const kickoffMs = Date.parse(game?.kickoff_iso || game?.kickoffIso || '');
  const feedMs = Date.parse(feed?.feedTimestamp || '');
  const fetchedMs = Date.parse(feed?.fetchedAt || '');
  const sourceUrl = String(feed?.sourceUrl || '');
  const expectedUrl = ESPN.SOURCE_URL;

  if (!Number.isFinite(nowMs) || !Number.isFinite(kickoffMs) || kickoffMs <= nowMs) {
    return unknown('invalid_or_started_target_game');
  }
  if (feed?.source !== 'ESPN NFL injuries API' || sourceUrl !== expectedUrl ||
      !manifestSource || manifestSource.url !== expectedUrl ||
      manifestSource.fetchedAt !== feed?.fetchedAt ||
      manifestSource.feedTimestamp !== feed?.feedTimestamp ||
      Number(manifestSource.teams) !== ESPN.TEAM_ABBREVIATIONS.length ||
      Number(manifestSource.rows) !== Number(feed?.injuryCount)) {
    return unknown('unverified_espn_source_or_manifest_mismatch');
  }
  if (!Number.isInteger(Number(game?.season)) || Number(feed?.season) !== Number(game.season)) {
    return unknown('season_mismatch');
  }
  if (!Number.isFinite(feedMs) || !Number.isFinite(fetchedMs) ||
      feedMs > fetchedMs || fetchedMs > nowMs + FUTURE_CLOCK_SKEW_MS ||
      feedMs > nowMs + FUTURE_CLOCK_SKEW_MS || feedMs >= kickoffMs || fetchedMs >= kickoffMs) {
    return unknown('invalid_or_post_kickoff_espn_timestamps');
  }
  if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0 ||
      nowMs - fetchedMs > maxAgeMs || nowMs - feedMs > maxAgeMs) {
    return unknown('stale_espn_feed', { source: feed.source, sourceUrl,
      feedTimestamp: feed.feedTimestamp, fetchedAt: feed.fetchedAt });
  }

  const expectedTeams = ESPN.TEAM_ABBREVIATIONS;
  if (!Array.isArray(feed.teams) || feed.teamCount !== expectedTeams.length ||
      feed.teams.length !== expectedTeams.length) {
    return unknown('incomplete_espn_team_coverage');
  }
  const teamRows = new Map();
  for (const row of feed.teams) {
    const team = ESPN.canonicalTeam(row?.abbreviation);
    if (!expectedTeams.includes(team) || teamRows.has(team) || !Array.isArray(row?.injuries)) {
      return unknown('invalid_or_ambiguous_espn_team_coverage');
    }
    teamRows.set(team, row);
  }
  if (expectedTeams.some(team => !teamRows.has(team))) {
    return unknown('incomplete_espn_team_coverage');
  }

  const playerTeam = ESPN.canonicalTeam(player?.team);
  const homeTeam = ESPN.canonicalTeam(game?.home_team || game?.homeTeam);
  const awayTeam = ESPN.canonicalTeam(game?.away_team || game?.awayTeam);
  const gsisId = String(player?.gsis_id || player?.gsisId || '').trim();
  const espnId = String(player?.espn_id || player?.espnId || '').trim();
  if (!gsisId || !espnId || !expectedTeams.includes(playerTeam) ||
      (playerTeam !== homeTeam && playerTeam !== awayTeam)) {
    return unknown('missing_or_unverified_player_team_identity');
  }

  const occurrences = [];
  for (const [team, row] of teamRows) {
    for (const injury of row.injuries) {
      const idMatch = espnId && String(injury?.athleteId || '').trim() === espnId;
      const nameMatch = normalizeName(injury?.name) === normalizeName(player.name || player.full_name);
      if (idMatch) occurrences.push({ team, injury });
    }
  }
  if (occurrences.length === 0) {
    return unknown('player_not_listed_in_espn_injury_feed', {
      source: feed.source, sourceUrl, feedTimestamp: feed.feedTimestamp,
      fetchedAt: feed.fetchedAt, gsisId, espnId, team: playerTeam,
    });
  }
  if (occurrences.length !== 1 || occurrences[0].team !== playerTeam) {
    return unknown('ambiguous_or_wrong_team_espn_identity');
  }

  const injury = occurrences[0].injury;
  if (normalizeName(injury.name) !== normalizeName(player.name || player.full_name) ||
      ESPN.canonicalTeam(injury.team) !== playerTeam) {
    return unknown('espn_id_name_identity_conflict');
  }
  const category = ESPN.classifyStatus(injury.status);
  const source = { source: feed.source, sourceUrl, feedTimestamp: feed.feedTimestamp,
    fetchedAt: feed.fetchedAt, gsisId, espnId, team: playerTeam,
    matchedBy: 'exact_espn_athlete_id_and_name_and_team',
    rawStatus: injury.status, statusCategory: category };

  if (category === 'out' || category === 'injured_reserve') {
    return { status: 'out', eligible: false, reason: 'espn_reports_out_or_injured_reserve', source };
  }
  if (category === 'doubtful') {
    return unknown('espn_reports_doubtful_unresolved', source);
  }
  if (category === 'questionable') {
    return { status: 'questionable', eligible: false, reason: 'espn_reports_questionable', source };
  }
  if (category === 'active') {
    return { status: 'available', eligible: true, reason: 'espn_explicit_active_status', source };
  }
  return { status: 'unknown', eligible: false, reason: 'espn_status_not_decisive', source };
}

function adjudicateFinalAvailability({ espnDecision, existingInjury = {}, existingReviewRequired = false,
  existingHardOut = false, officialInactive = null } = {}) {
  const sourceConflict = /conflict/i.test(String(officialInactive?.reason || '')) ||
    (Array.isArray(officialInactive?.conflicts) && officialInactive.conflicts.length > 0);
  const rosterSource = officialInactive?.rosterSource;
  let rosterUrl = null;
  try { rosterUrl = new URL(rosterSource?.sourceUrl || ''); } catch {}
  const rosterSourceAt = Date.parse(rosterSource?.sourceTimestamp || '');
  const rosterFetchedAt = Date.parse(rosterSource?.fetchedAt || '');
  const rosterTeamId = String(rosterSource?.teamId || '');
  const identity = rosterSource?.identityEvidence;
  let nflProfileUrl = null, espnIdentityUrl = null, gsisRegistryUrl = null;
  try { nflProfileUrl = new URL(identity?.sources?.nfl?.url || ''); } catch {}
  try { espnIdentityUrl = new URL(identity?.sources?.espn?.url || ''); } catch {}
  try { gsisRegistryUrl = new URL(identity?.sources?.gsis?.provenance?.url || ''); } catch {}
  const independentIdentityVerified = identity?.status === 'verified' &&
    identity?.matchedBy === 'exact_normalized_name_date_of_birth_and_team' &&
    String(identity?.gsisId || '') === String(rosterSource?.gsisId || '') &&
    String(identity?.espnId || '') === String(rosterSource?.espnId || '') &&
    String(identity?.team || '') === String(rosterSource?.team || '') &&
    /^\\d{4}-\\d{2}-\\d{2}$/.test(String(identity?.dateOfBirth || '')) &&
    nflProfileUrl?.protocol === 'https:' && ['nfl.com','www.nfl.com'].includes(nflProfileUrl.hostname) &&
    /^\\/players\\/[^/]+\\/?$/i.test(nflProfileUrl.pathname) &&
    espnIdentityUrl?.protocol === 'https:' && espnIdentityUrl.hostname === 'site.api.espn.com' &&
    espnIdentityUrl.toString() === String(rosterSource?.sourceUrl || '') &&
    gsisRegistryUrl?.protocol === 'https:' &&
    Number.isFinite(Date.parse(identity?.sources?.nfl?.fetchedAt || '')) &&
    Number.isFinite(Date.parse(identity?.sources?.nfl?.rosterFetchedAt || '')) &&
    Number.isFinite(Date.parse(identity?.sources?.espn?.fetchedAt || '')) &&
    Number.isFinite(Date.parse(identity?.sources?.gsis?.provenance?.fetchedAt || '')) &&
    /^\\/teams\\/[a-z0-9-]+\\/roster$/i.test(String(identity?.sources?.nfl?.rosterUrl || '').replace(/^https:\/\/(?:www\.)?nfl\.com/i, '')) &&
    /^https:\/\/(?:www\.)?nfl\.com\/teams\//i.test(String(identity?.sources?.nfl?.rosterUrl || '')) &&
    /^[a-f0-9]{64}$/i.test(String(identity?.sources?.nfl?.sha256 || '')) &&
    Number.isInteger(Number(identity?.sources?.nfl?.bytes)) && Number(identity.sources.nfl.bytes) > 0 &&
    /^[a-f0-9]{64}$/i.test(String(identity?.sources?.nfl?.rosterSha256 || '')) &&
    Number.isInteger(Number(identity?.sources?.nfl?.rosterBytes)) && Number(identity.sources.nfl.rosterBytes) > 0;
  const officialRosterIdentityAndSourceVerified =
    rosterSource?.source === 'ESPN NFL team roster API' &&
    rosterSource?.identityMappingStatus === 'verified_independent_name_dob_team' &&
    independentIdentityVerified &&
    String(rosterSource?.espnId || '').trim() !== '' &&
    String(rosterSource?.team || '').trim() !== '' && rosterTeamId !== '' &&
    rosterUrl?.protocol === 'https:' && rosterUrl?.hostname === 'site.api.espn.com' &&
    rosterUrl?.pathname === `/apis/site/v2/sports/football/nfl/teams/${rosterTeamId}/roster` &&
    rosterUrl?.searchParams.get('limit') === '500' &&
    Number.isFinite(rosterSourceAt) && Number.isFinite(rosterFetchedAt) &&
    rosterSourceAt <= rosterFetchedAt + 60000;
  const officialConfirmedInactive = officialInactive?.status === 'out' &&
    officialInactive?.evidenceStatus === 'verified_official_inactive' &&
    officialRosterIdentityAndSourceVerified;
  const officialRosterConfirmedActive = officialInactive?.status === 'active' &&
    officialInactive?.evidenceStatus === 'verified_official_not_listed' &&
    officialRosterIdentityAndSourceVerified; 
  const espnRosterConflict = officialRosterConfirmedActive && espnDecision?.status === 'out';
  const primaryReportStatus = String(existingInjury.report || '').toLowerCase().replace(/[ _-]+/g, ' ').trim();
  const doubtfulHold = primaryReportStatus === 'doubtful' ||
    espnDecision?.reason === 'espn_reports_doubtful_unresolved';
  const confirmedPrimaryOut = Boolean(existingHardOut && !doubtfulHold && !sourceConflict);
  let status = 'unknown', reason = 'unresolved_status';
  if (officialConfirmedInactive) {
    status = 'out'; reason = 'verified_official_nfl_inactive';
  } else if (sourceConflict || espnRosterConflict) {
    status = 'unknown'; reason = 'conflicting_status_evidence_unresolved';
  } else if (doubtfulHold) {
    status = 'unknown'; reason = 'doubtful_status_unresolved';
  } else if (confirmedPrimaryOut) {
    status = 'out'; reason = 'existing_confirmed_out_hold';
  } else if (espnDecision?.status === 'out') {
    status = 'out'; reason = espnDecision.reason || 'espn_confirmed_out';
  } else if (espnDecision?.status === 'questionable') {
    status = 'questionable'; reason = espnDecision.reason || 'espn_questionable_unresolved';
  } else if (espnDecision?.status === 'available' && officialRosterConfirmedActive && existingInjury.status === 'available' &&
      existingInjury.playable === true && !existingReviewRequired && !existingHardOut) {
    status = 'available'; reason = 'fresh_espn_active_and_existing_holds_cleared';
  } else {
    reason = !officialRosterConfirmedActive && espnDecision?.status === 'available'
      ? 'official_game_day_roster_confirmation_missing'
      : espnDecision?.reason || (existingReviewRequired ? 'existing_verification_hold' : 'unresolved_status');
  }
  const eligible = status === 'available' && espnDecision?.eligible === true &&
    existingInjury.playable === true && !existingReviewRequired && !existingHardOut;
  return { status, eligible, reason };
}

module.exports = { DEFAULT_MAX_AGE_MS, validateEspnFinalAvailability, adjudicateFinalAvailability };
