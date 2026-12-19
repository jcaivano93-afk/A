'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ESPN = require('./espn-injuries');
const Rosters = require('./espn-rosters');

const kickoffIso = '2026-12-20T18:00:00.000Z';
const fetchedAt = '2026-12-20T17:30:00.000Z';
const timestamp = '2026-12-20T17:29:00.000Z';
const teamIds = { ARI:'22', ATL:'1', BAL:'33', BUF:'2', CAR:'29', CHI:'3', CIN:'4', CLE:'5',
  DAL:'6', DEN:'7', DET:'8', GB:'9', HOU:'34', IND:'11', JAX:'30', KC:'12', LAC:'24',
  LAR:'14', LV:'13', MIA:'15', MIN:'16', NE:'17', NO:'18', NYG:'19', NYJ:'20',
  PHI:'21', PIT:'23', SEA:'26', SF:'25', TB:'27', TEN:'10', WSH:'28' };
const teams = ESPN.TEAM_ABBREVIATIONS.map(abbreviation => ({
  team: { id: teamIds[abbreviation], abbreviation, displayName: abbreviation },
}));
function directory(overrides = {}) {
  return { sports: [{ id: '20', leagues: [{ abbreviation: 'NFL',
    season: { year: 2026 }, teams, ...overrides }] }] };
}
function roster(team = 'TB', teamId = '27', athletes = null, overrides = {}) {
  return {
    status: 'success', timestamp, season: { year: 2026, type: 2 },
    team: { id: teamId, abbreviation: team },
    athletes: athletes || [
      { position: 'offense', items: [{ id: '12345', fullName: 'Test Player',
        position: { abbreviation: 'WR' }, status: { name: 'Active', type: 'active' } }] },
      { position: 'practiceSquad', items: [{ id: '67890', fullName: 'Practice Player',
        position: { abbreviation: 'WR' }, status: { name: 'Practice Squad', type: 'practice-squad' } }] },
    ],
    ...overrides,
  };
}
function playersByGsis() {
  return { 'gsis-123': { espn_id: '12345', display_name: 'Test Player', latest_team: 'TB' } };
}

test('ESPN team directory requires exactly one identity for every NFL team', () => {
  const result = Rosters.normalizeTeamDirectory(directory(), { season: 2026 });
  assert.equal(result.teams.length, 32);
  assert.equal(result.teams.find(team => team.abbreviation === 'TB').id, '27');
  assert.throws(() => Rosters.normalizeTeamDirectory(directory({ teams: teams.slice(0, 31) }),
    { season: 2026 }), /exactly 32/);
  assert.throws(() => Rosters.normalizeTeamDirectory(directory({ season: { year: 2025 } }),
    { season: 2026 }), /wrong NFL season/);
});

test('ESPN roster normalization preserves source identity and validates the GSIS crosswalk against ESPN athlete ID', () => {
  const rows = Rosters.normalizeTeamRoster(roster(), {
    team: 'TB', teamId: '27', season: 2026, week: 16, kickoffIso, fetchedAt,
    playersByGsis: playersByGsis(), sourceUrl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/27/roster?limit=500',
  });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    season: 2026, week: 16, team: 'TB', gsis_id: 'gsis-123', espn_id: '12345',
    full_name: 'Test Player', position: 'WR', status: 'ACT', rosterGroup: 'offense',
    identityMappingStatus: 'unique_registry_crosswalk', source: Rosters.SOURCE,
    sourceUrl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/27/roster?limit=500',
    sourceTimestamp: timestamp, fetchedAt, sourceTeamId: '27', sourceTeam: 'TB',
  });
  assert.equal(rows[1].status, 'PRA');
});

test('ESPN roster refuses stale, future, post-kickoff, wrong-season and wrong-team payloads', () => {
  const args = { team: 'TB', teamId: '27', season: 2026, week: 16, kickoffIso, fetchedAt,
    playersByGsis: playersByGsis(), sourceUrl: 'https://example.test/roster' };
  assert.throws(() => Rosters.normalizeTeamRoster(roster('TB','27',null,
    { timestamp: '2026-12-20T16:00:00.000Z' }), args), /stale/);
  assert.throws(() => Rosters.normalizeTeamRoster(roster('TB','27',null,
    { timestamp: '2026-12-20T18:01:00.000Z' }), args), /timestamps/);
  assert.throws(() => Rosters.normalizeTeamRoster(roster('TB','27',null,
    { season: { year: 2025 } }), args), /season/);
  assert.throws(() => Rosters.normalizeTeamRoster(roster('NO','18'), args), /identity/);
  assert.throws(() => Rosters.normalizeTeamRoster(roster('TB','27'), { ...args,
    fetchedAt: '2026-12-20T18:01:00.000Z' }), /timestamps/);
});

test('duplicate ESPN athlete IDs in a team roster are rejected rather than arbitrarily selected', () => {
  const duplicate = roster('TB', '27', [
    { position: 'offense', items: [
      { id: '12345', fullName: 'Test Player', position: { abbreviation: 'WR' }, status: { type: 'active' } },
      { id: '12345', fullName: 'Other Player', position: { abbreviation: 'WR' }, status: { type: 'active' } },
    ] },
  ]);
  assert.throws(() => Rosters.normalizeTeamRoster(duplicate, {
    team: 'TB', teamId: '27', season: 2026, week: 16, kickoffIso, fetchedAt,
    playersByGsis: playersByGsis(), sourceUrl: 'https://example.test/roster',
  }), /duplicate athlete identity/);
});

test('ambiguous or missing GSIS-to-ESPN mappings remain explicitly unresolved', () => {
  const ambiguous = { 'gsis-1': { espn_id: '12345' }, 'gsis-2': { espn_id: '12345' } };
  const rows = Rosters.normalizeTeamRoster(roster(), {
    team: 'TB', teamId: '27', season: 2026, week: 16, kickoffIso, fetchedAt,
    playersByGsis: ambiguous, sourceUrl: 'https://example.test/roster',
  });
  assert.equal(rows[0].gsis_id, null);
  assert.equal(rows[0].identityMappingStatus, 'ambiguous_registry_crosswalk');
  const missing = Rosters.normalizeTeamRoster(roster(), {
    team: 'TB', teamId: '27', season: 2026, week: 16, kickoffIso, fetchedAt,
    playersByGsis: {}, sourceUrl: 'https://example.test/roster',
  });
  assert.equal(missing[0].gsis_id, null);
  assert.equal(missing[0].identityMappingStatus, 'missing_registry_crosswalk');
});

test('GSIS crosswalk is withheld when ESPN roster name or current team conflicts with the player registry', () => {
  const wrongTeam = Rosters.normalizeTeamRoster(roster(), {
    team: 'TB', teamId: '27', season: 2026, week: 16, kickoffIso, fetchedAt,
    playersByGsis: { 'gsis-123': { espn_id: '12345', display_name: 'Test Player', latest_team: 'ATL' } },
    sourceUrl: 'https://example.test/roster',
  });
  assert.equal(wrongTeam[0].gsis_id, null);
  assert.equal(wrongTeam[0].identityMappingStatus, 'registry_team_mismatch');
  const wrongName = Rosters.normalizeTeamRoster(roster(), {
    team: 'TB', teamId: '27', season: 2026, week: 16, kickoffIso, fetchedAt,
    playersByGsis: { 'gsis-123': { espn_id: '12345', display_name: 'Different Player', latest_team: 'TB' } },
    sourceUrl: 'https://example.test/roster',
  });
  assert.equal(wrongName[0].gsis_id, null);
  assert.equal(wrongName[0].identityMappingStatus, 'registry_name_mismatch');
});

test('live roster fetch resolves target teams from a complete ESPN directory and retains per-team source digests', async () => {
  const payloads = [
    directory(),
    roster('TB', '27'),
    roster('ATL', '1'),
  ];
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    const payload = payloads.shift();
    return { ok: true, arrayBuffer: async () => Buffer.from(JSON.stringify(payload)) };
  };
  const times = [new Date(fetchedAt), new Date(fetchedAt), new Date(fetchedAt)];
  const result = await Rosters.fetchGameRosters({
    game: { season: 2026, week: 16, home_team: 'TB', away_team: 'ATL', kickoff_iso: kickoffIso },
    fetchImpl, now: () => times.shift(), playersByGsis: playersByGsis(),
  });
  assert.equal(calls.length, 3);
  assert.equal(result.sourceRefresh.validated, true);
  assert.deepEqual(result.sourceRefresh.targetTeams, ['TB', 'ATL']);
  assert.equal(result.sourceRefresh.teamSources.length, 2);
  assert.match(result.sourceRefresh.teamSources[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(result.rows.length, 4);
});

console.log('PASS independent ESPN roster source contract tests');
