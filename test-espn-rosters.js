'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const ESPN=require('./espn-injuries'),Rosters=require('./espn-rosters');
const kickoffIso='2026-12-20T18:00:00.000Z',fetchedAt='2026-12-20T17:30:00.000Z',timestamp='2026-12-20T17:29:00.000Z';
const teamIds={ARI:'22',ATL:'1',BAL:'33',BUF:'2',CAR:'29',CHI:'3',CIN:'4',CLE:'5',DAL:'6',DEN:'7',DET:'8',GB:'9',HOU:'34',IND:'11',JAX:'30',KC:'12',LAC:'24',LAR:'14',LV:'13',MIA:'15',MIN:'16',NE:'17',NO:'18',NYG:'19',NYJ:'20',PHI:'21',PIT:'23',SEA:'26',SF:'25',TB:'27',TEN:'10',WSH:'28'};
const teamNames={TB:'Tampa Bay Buccaneers',ATL:'Atlanta Falcons'};
const teams=ESPN.TEAM_ABBREVIATIONS.map(abbreviation=>({team:{id:teamIds[abbreviation],abbreviation,displayName:teamNames[abbreviation]||abbreviation}}));
function directory(overrides={}){return{sports:[{id:'20',leagues:[{abbreviation:'NFL',season:{year:2026},teams,...overrides}]}]};}
function roster(team='TB',teamId='27',athletes=null,overrides={}){return{status:'success',timestamp,season:{year:2026,type:2},team:{id:teamId,abbreviation:team},athletes:athletes||[
 {position:'offense',items:[{id:'12345',fullName:'Test Player',dateOfBirth:'2000-01-02T08:00Z',position:{abbreviation:'WR'},status:{name:'Active',type:'active'}}]},
 {position:'practiceSquad',items:[{id:'67890',fullName:'Practice Player',dateOfBirth:'2001-02-03T08:00Z',position:{abbreviation:'WR'},status:{name:'Practice Squad',type:'practice-squad'}}]},
],...overrides};}
function gsisRecord(){return{gsis_id:'gsis-123',espn_id:'CORRUPT-REGISTRY-ID',display_name:'Test Player',birth_date:'2000-01-02',latest_team:'TB'};}
const nflRosterHtml='<html><head><title>Tampa Bay Buccaneers 2026 Player Roster | NFL.com</title></head><body><a href="https://www.nfl.com/players/test-player/">Test Player</a></body></html>';
const nflProfileHtml='<script type="application/ld+json">'+JSON.stringify({'@context':'http://schema.org','@type':'SportsTeam',name:'Tampa Bay Buccaneers',member:{'@type':'OrganizationRole',member:{'@type':'Person',name:'Test Player',birthDate:'2000-01-02',url:'https://league-frontend.pocket.nfl.com/players/test-player/'}}})+'</script>';

test('ESPN team directory requires exactly one identity for every NFL team',()=>{
 const result=Rosters.normalizeTeamDirectory(directory(),{season:2026});assert.equal(result.teams.length,32);assert.equal(result.teams.find(t=>t.abbreviation==='TB').id,'27');
 assert.throws(()=>Rosters.normalizeTeamDirectory(directory({teams:teams.slice(0,31)}),{season:2026}),/exactly 32/);
 assert.throws(()=>Rosters.normalizeTeamDirectory(directory({season:{year:2025}}),{season:2026}),/wrong NFL season/);
});

test('ESPN roster normalization retains ESPN DOB but never creates a GSIS crosswalk from registry ESPN IDs',()=>{
 const rows=Rosters.normalizeTeamRoster(roster(),{team:'TB',teamId:'27',season:2026,week:16,kickoffIso,fetchedAt,sourceUrl:'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/27/roster?limit=500'});
 assert.equal(rows.length,2);assert.equal(rows[0].gsis_id,null);assert.equal(rows[0].espn_id,'12345');
 assert.equal(rows[0].dateOfBirth,'2000-01-02T08:00Z');assert.equal(rows[0].identityMappingStatus,'unresolved_independent_identity');assert.equal(rows[1].status,'PRA');
});

test('ESPN roster refuses stale, future, post-kickoff, wrong-season and wrong-team payloads',()=>{
 const args={team:'TB',teamId:'27',season:2026,week:16,kickoffIso,fetchedAt,sourceUrl:'https://example.test/roster'};
 assert.throws(()=>Rosters.normalizeTeamRoster(roster('TB','27',null,{timestamp:'2026-12-20T16:00:00.000Z'}),args),/stale/);
 assert.throws(()=>Rosters.normalizeTeamRoster(roster('TB','27',null,{timestamp:'2026-12-20T18:01:00.000Z'}),args),/timestamps/);
 assert.throws(()=>Rosters.normalizeTeamRoster(roster('TB','27',null,{season:{year:2025}}),args),/season/);
 assert.throws(()=>Rosters.normalizeTeamRoster(roster('NO','18'),args),/identity/);
 assert.throws(()=>Rosters.normalizeTeamRoster(roster('TB','27'),{...args,fetchedAt:'2026-12-20T18:01:00.000Z'}),/timestamps/);
});

test('duplicate ESPN athlete IDs in a team roster are rejected',()=>{
 const duplicate=roster('TB','27',[{position:'offense',items:[
  {id:'12345',fullName:'Test Player',dateOfBirth:'2000-01-02',position:{abbreviation:'WR'},status:{type:'active'}},
  {id:'12345',fullName:'Other Player',dateOfBirth:'2001-01-02',position:{abbreviation:'WR'},status:{type:'active'}},
 ]}]);
 assert.throws(()=>Rosters.normalizeTeamRoster(duplicate,{team:'TB',teamId:'27',season:2026,week:16,kickoffIso,fetchedAt,sourceUrl:'https://example.test/roster'}),/duplicate athlete identity/);
});

test('live target identity uses NFL profile, ESPN DOB and GSIS DOB/team; corrupt registry ESPN ID is ignored',async()=>{
 const payloads=[directory(),roster('TB','27'),roster('ATL','1'),nflRosterHtml,nflProfileHtml];
 const urls=[];
 const fetchImpl=async url=>{urls.push(String(url));const payload=payloads.shift();return{ok:true,url:String(url),arrayBuffer:async()=>Buffer.from(typeof payload==='string'?payload:JSON.stringify(payload))};};
 const times=Array.from({length:5},()=>new Date(fetchedAt));
 const gsisSource={url:'https://github.com/nflverse/nflverse-data/releases/download/players/players.csv',fetchedAt:'2026-12-20T16:00:00.000Z',rows:20000};
 const result=await Rosters.fetchGameRosters({game:{season:2026,week:16,home_team:'TB',away_team:'ATL',kickoff_iso:kickoffIso},
  fetchImpl,now:()=>times.shift(),playersByGsis:{'gsis-123':gsisRecord()},
  targetPlayer:{gsis_id:'gsis-123',team:'TB',full_name:'Test Player'},gsisSource});
 assert.equal(urls.length,5);assert.match(urls[3],/nfl\.com\/teams\/tampa-bay-buccaneers\/roster/);
 assert.equal(result.sourceRefresh.validated,true);assert.equal(result.identityEvidence.status,'verified');
 assert.equal(result.identityEvidence.espnId,'12345');assert.notEqual(result.identityEvidence.espnId,gsisRecord().espn_id);
 const target=result.rows.find(row=>row.espn_id==='12345'&&row.team==='TB');
 assert.equal(target.gsis_id,'gsis-123');assert.equal(target.identityMappingStatus,'verified_independent_name_dob_team');
 assert.equal(target.identityEvidence.status,'verified');assert.equal(result.sourceRefresh.independentIdentity.status,'verified');
});

test('without a target player independent identity remains unresolved and no registry mapping is applied',async()=>{
 const payloads=[directory(),roster('TB','27'),roster('ATL','1')],times=Array.from({length:3},()=>new Date(fetchedAt));
 const result=await Rosters.fetchGameRosters({game:{season:2026,week:16,home_team:'TB',away_team:'ATL',kickoff_iso:kickoffIso},
  fetchImpl:async()=>({ok:true,arrayBuffer:async()=>Buffer.from(JSON.stringify(payloads.shift()))}),now:()=>times.shift(),playersByGsis:{'gsis-123':gsisRecord()}});
 assert.equal(result.identityEvidence.status,'unresolved');assert.equal(result.identityEvidence.reason,'target_player_not_supplied');
 assert.equal(result.rows.every(row=>row.gsis_id===null),true);
});
console.log('PASS independent ESPN roster identity source contract tests');
