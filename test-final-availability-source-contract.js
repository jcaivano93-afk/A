'use strict';

const assert = require('node:assert/strict');
const { validateEspnFinalAvailability, adjudicateFinalAvailability } = require('./final-availability-source-contract');

const now = Date.parse('2026-12-19T18:00:00.000Z');
const kickoffIso = '2026-12-19T18:30:00.000Z';
const player = { gsis_id: 'GSIS-1', espn_id: 'ESPN-101', name: 'Test Player', team: 'TB' };
function feed({ feedTimestamp = '2026-12-19T17:40:00.000Z',
  fetchedAt = '2026-12-19T17:45:00.000Z', entries = [], teamsOverride } = {}) {
  const teams = Array.from({ length: 32 }, (_, i) => ({
    abbreviation: require('./espn-injuries').TEAM_ABBREVIATIONS[i],
    injuries: [], coverageStatus: 'no_reported_injury_entries',
  }));
  const tb = teams.find(row => row.abbreviation === 'TB');
  tb.injuries = entries;
  tb.coverageStatus = entries.length ? 'injury_entries_reported' : 'no_reported_injury_entries';
  return {
    source: 'ESPN NFL injuries API',
    sourceUrl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries',
    season: 2026, feedTimestamp, fetchedAt, teamCount: 32,
    injuryCount: (teamsOverride || teams).reduce((sum, row) => sum + row.injuries.length, 0),
    teams: teamsOverride || teams,
  };
}
function manifest(value) { return { url: value.sourceUrl, fetchedAt: value.fetchedAt,
  feedTimestamp: value.feedTimestamp, teams: value.teamCount, rows: value.injuryCount }; }
function entry(athleteId, status, team = 'TB') {
  return { athleteId, team, name: 'Test Player', status, statusCategory: require('./espn-injuries').classifyStatus(status) };
}

const validFeed = feed({ entries: [entry('ESPN-101', 'Questionable')] });
const questionable = validateEspnFinalAvailability({ feed: validFeed, manifestSource: manifest(validFeed), player, game: { week: 16, season: 2026,
  home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
assert.equal(questionable.status, 'questionable');
assert.equal(questionable.eligible, false);
assert.equal(questionable.source.source, 'ESPN NFL injuries API');
assert.equal(questionable.source.feedTimestamp, validFeed.feedTimestamp);
assert.equal(questionable.source.fetchedAt, validFeed.fetchedAt);

const activeFeed = feed({ entries: [entry('ESPN-101', 'Active')] });
const active = validateEspnFinalAvailability({ feed: activeFeed, manifestSource: manifest(activeFeed), player,
  game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
assert.equal(active.status, 'available', 'only an explicit ESPN active entry with exact athlete identity can support availability');
assert.equal(active.eligible, true);

const wrongTeamFeed = feed({ entries: [entry('ESPN-101', 'Active', 'NO')] });
const wrongTeam = validateEspnFinalAvailability({ feed: wrongTeamFeed, manifestSource: manifest(wrongTeamFeed), player,
  game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
assert.equal(wrongTeam.status, 'unknown', 'an ESPN athlete whose own team conflicts with the feed team must remain unresolved');
assert.equal(wrongTeam.eligible, false);

const mismatchedManifest = validateEspnFinalAvailability({ feed: validFeed,
  manifestSource: { ...manifest(validFeed), fetchedAt: '2026-12-19T17:44:00.000Z' }, player,
  game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
assert.equal(mismatchedManifest.status, 'unknown', 'manifest timestamps must match the exact persisted ESPN feed');
assert.equal(mismatchedManifest.eligible, false);

const absent = validateEspnFinalAvailability({ feed: feed(), manifestSource: manifest(feed()), player,
  game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
assert.equal(absent.status, 'unknown', 'absence from an injury feed is not proof of availability');
assert.equal(absent.eligible, false);

for (const [label, staleFeed] of [
  ['stale fetch', feed({ fetchedAt: '2026-12-19T16:59:59.000Z' })],
  ['post-kickoff feed', feed({ feedTimestamp: '2026-12-19T18:31:00.000Z', fetchedAt: '2026-12-19T18:32:00.000Z' })],
  ['future fetch', feed({ fetchedAt: '2026-12-19T18:02:00.000Z' })],
]) {
  const result = validateEspnFinalAvailability({ feed: staleFeed, manifestSource: manifest(staleFeed), player,
    game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
  assert.equal(result.status, 'unknown', label);
  assert.equal(result.eligible, false, label);
}

for (const [label, entries] of [
  ['duplicate ESPN identity', [entry('ESPN-101', 'Questionable'), entry('ESPN-101', 'Out')]],
  ['wrong ESPN identity', [entry('ESPN-999', 'Out')]],
]) {
  const result = validateEspnFinalAvailability({ feed: feed({ entries }), manifestSource: manifest(feed({ entries })), player,
    game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
  assert.equal(result.status, 'unknown', label);
  assert.equal(result.eligible, false, label);
}

for (const [rawStatus, expected] of [['Out', 'out'], ['Doubtful', 'unknown'], ['Questionable', 'questionable']]) {
  const result = validateEspnFinalAvailability({ feed: feed({ entries: [entry('ESPN-101', rawStatus)] }),
    manifestSource: manifest(feed({ entries: [entry('ESPN-101', rawStatus)] })), player,
    game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
  assert.equal(result.status, expected, rawStatus);
  assert.equal(result.eligible, false, rawStatus);
}

const malformedCoverage = feed();
malformedCoverage.teams = malformedCoverage.teams.filter(row => row.abbreviation !== 'TB');
malformedCoverage.teamCount = 31;
const uncovered = validateEspnFinalAvailability({ feed: malformedCoverage, manifestSource: manifest(malformedCoverage), player,
  game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
assert.equal(uncovered.status, 'unknown');
assert.equal(uncovered.eligible, false);

const noEspnIdentity = validateEspnFinalAvailability({ feed: validFeed, manifestSource: manifest(validFeed),
  player: { ...player, espn_id: null },
  game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now });
assert.equal(noEspnIdentity.status, 'unknown', 'missing ESPN athlete ID cannot establish independent player identity');
assert.equal(noEspnIdentity.eligible, false);

const independentIdentity = {
  status: 'verified', eligible: true, gsisId: 'GSIS-1', espnId: 'ESPN-101',
  name: 'test player', dateOfBirth: '2000-01-02', team: 'TB',
  matchedBy: 'exact_normalized_name_date_of_birth_and_team',
  sources: {
    nfl: { url: 'https://www.nfl.com/players/test-player/', fetchedAt: '2026-12-19T17:44:00.000Z', sha256: 'a'.repeat(64), bytes: 1200, rosterUrl: 'https://www.nfl.com/teams/tampa-bay-buccaneers/roster', rosterFetchedAt: '2026-12-19T17:43:00.000Z', rosterSha256: 'b'.repeat(64), rosterBytes: 5000 },
    espn: { url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/27/roster?limit=500',
      fetchedAt: '2026-12-19T17:45:00.000Z', sourceTimestamp: '2026-12-19T17:40:00.000Z', espnId: 'ESPN-101' },
    gsis: { provenance: { url: 'https://github.com/nflverse/nflverse-data/releases/download/players/players.csv',
      fetchedAt: '2026-12-19T17:30:00.000Z' } },
  },
};
const verifiedRosterActive = { status: 'active', evidenceStatus: 'verified_official_not_listed',
  rosterSource: { source: 'ESPN NFL team roster API',
    sourceUrl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/27/roster?limit=500',
    sourceTimestamp: '2026-12-19T17:40:00.000Z', fetchedAt: '2026-12-19T17:45:00.000Z',
    espnId: 'ESPN-101', gsisId: 'GSIS-1', dateOfBirth: '2000-01-02', team: 'TB', teamId: '27',
    identityMappingStatus: 'verified_independent_name_dob_team', identityEvidence: independentIdentity } };
const clearedActive = adjudicateFinalAvailability({
  espnDecision: active, existingInjury: { status: 'available', playable: true },
  existingReviewRequired: false, existingHardOut: false, officialInactive: verifiedRosterActive,
});
assert.deepEqual(clearedActive, { status: 'available', eligible: true,
  reason: 'fresh_espn_active_and_existing_holds_cleared' });

const forgedInactiveWithoutIdentity = adjudicateFinalAvailability({
  espnDecision: active, existingInjury: { status: 'available', playable: true },
  existingReviewRequired: false, existingHardOut: false,
  officialInactive: { status: 'out', evidenceStatus: 'verified_official_inactive',
    rosterSource: { ...verifiedRosterActive.rosterSource,
      identityMappingStatus: 'unique_registry_crosswalk', identityEvidence: null } },
});
assert.equal(forgedInactiveWithoutIdentity.status, 'unknown',
  'official inactive evidence cannot bypass independent player identity verification');

const activeWithHold = adjudicateFinalAvailability({
  espnDecision: active, existingInjury: { status: 'available', playable: true },
  existingReviewRequired: true, existingHardOut: false, officialInactive: verifiedRosterActive,
});
assert.equal(activeWithHold.status, 'unknown', 'fresh ESPN active cannot clear an existing verification hold');
assert.equal(activeWithHold.eligible, false);

const forgedRosterSource = adjudicateFinalAvailability({
  espnDecision: active, existingInjury: { status: 'available', playable: true },
  existingReviewRequired: false, existingHardOut: false,
  officialInactive: { ...verifiedRosterActive, rosterSource: {
    ...verifiedRosterActive.rosterSource, sourceUrl: 'https://example.com/fake-roster' } },
});
assert.equal(forgedRosterSource.status, 'unknown',
  'a forged or non-ESPN roster URL cannot establish independent player identity');

const circularRegistryRoster = adjudicateFinalAvailability({
  espnDecision: active, existingInjury: { status: 'available', playable: true },
  existingReviewRequired: false, existingHardOut: false,
  officialInactive: { ...verifiedRosterActive, rosterSource: {
    ...verifiedRosterActive.rosterSource, identityMappingStatus: 'unique_registry_crosswalk',
    identityEvidence: null } },
});
assert.equal(circularRegistryRoster.status, 'unknown',
  'the old registry ESPN-ID crosswalk must never establish final availability');

const noOfficialRoster = adjudicateFinalAvailability({
  espnDecision: active, existingInjury: { status: 'available', playable: true },
  existingReviewRequired: false, existingHardOut: false,
});
assert.equal(noOfficialRoster.status, 'unknown',
  'ESPN injury active alone cannot establish final availability without official inactive omission and current roster identity');
assert.equal(noOfficialRoster.eligible, false);

const espnOutConflict = adjudicateFinalAvailability({
  espnDecision: { status: 'out', eligible: false, reason: 'espn_reports_out' },
  existingInjury: { status: 'available', playable: true },
  existingReviewRequired: false, existingHardOut: false, officialInactive: verifiedRosterActive,
});
assert.equal(espnOutConflict.status, 'unknown',
  'an ESPN out designation conflicting with official inactive-list omission must remain unresolved');

const doubtfulDecision = validateEspnFinalAvailability({
  feed: feed({ entries: [entry('ESPN-101', 'Doubtful')] }),
  manifestSource: manifest(feed({ entries: [entry('ESPN-101', 'Doubtful')] })), player,
  game: { week: 16, season: 2026, home_team: 'TB', away_team: 'NO', kickoff_iso: kickoffIso }, now,
});
assert.equal(adjudicateFinalAvailability({ espnDecision: doubtfulDecision,
  existingInjury: { status: 'out', report: 'Doubtful', playable: false },
  existingReviewRequired: false, existingHardOut: true }).status, 'unknown',
'doubtful remains unresolved even when the legacy audit represented it as hard-out');

const conflictingOut = adjudicateFinalAvailability({
  espnDecision: { status: 'out', eligible: false, reason: 'espn_reports_out' },
  existingInjury: { status: 'out', report: 'Out', playable: false },
  existingReviewRequired: true, existingHardOut: true,
  officialInactive: { status: 'unknown', reason: 'source_conflict',
    conflicts: [{ source: 'nflverse', status: 'out', officialStatus: 'not_listed_on_inactive_report' }] },
});
assert.equal(conflictingOut.status, 'unknown', 'conflicting source evidence must remain unresolved');
assert.equal(conflictingOut.eligible, false);

const rosterConflict = adjudicateFinalAvailability({
  espnDecision: { status: 'out', eligible: false, reason: 'espn_reports_out' },
  existingInjury: { status: 'out', report: 'Out', playable: false },
  existingReviewRequired: true, existingHardOut: true,
  officialInactive: { status: 'unknown', reason: 'roster_status_conflict' },
});
assert.equal(rosterConflict.status, 'unknown',
  'roster or source conflicts must not be converted into a confident availability decision');

const officialInactiveDecision = adjudicateFinalAvailability({
  espnDecision: active, existingInjury: { status: 'questionable', playable: null },
  existingReviewRequired: true, existingHardOut: false,
  officialInactive: { ...verifiedRosterActive, status: 'out', evidenceStatus: 'verified_official_inactive' },
});
assert.equal(officialInactiveDecision.status, 'out',
  'verified official NFL inactive evidence remains the strongest game-day exclusion');
assert.equal(officialInactiveDecision.eligible, false);

const primaryOutDecision = adjudicateFinalAvailability({
  espnDecision: absent, existingInjury: { status: 'out', report: 'Out', playable: false },
  existingReviewRequired: false, existingHardOut: true,
});
assert.equal(primaryOutDecision.status, 'out');

console.log('PASS final ESPN availability source contract fail-closed cases');
