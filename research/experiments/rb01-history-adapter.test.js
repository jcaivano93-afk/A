'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { adaptTeamGame } = require('./rb01-history-adapter');

const cutoff = '2026-12-20T18:00:00Z';
const make = () => ({
  target: {gameId:'target', kickoff:cutoff, season:2026},
  game: {gameId:'g1', kickoff:'2026-12-13T18:00:00Z', finalAt:'2026-12-13T21:20:00Z', season:2026, week:14, type:'REG', teams:['AAA','BBB']},
  team:'AAA',
  evidence: {complete:true, identityVerified:true, classificationVerified:true, participationVerified:true, observedAt:'2026-12-13T23:00:00Z', sourceId:'official-gamebook-g1'},
  independentTotal: {teamCarries:31, halfbackCarries:24, observedAt:'2026-12-14T12:00:00Z', sourceId:'independent-boxscore-g1', verified:true},
  participants:[
    {playerId:'p1',team:'AAA',role:'HB',played:true},
    {playerId:'p2',team:'AAA',role:'HB',played:true},
    {playerId:'p3',team:'AAA',role:'HB',played:true},
    {playerId:'p4',team:'AAA',role:'FB',played:true},
    {playerId:'p5',team:'AAA',role:'QB',played:true},
    {playerId:'p6',team:'AAA',role:'OTHER',played:true},
    {playerId:'p7',team:'AAA',role:'HB',played:false}
  ],
  stats:[
    {game_id:'g1',gsis_id:'p1',team:'AAA',stats:{rush_attempts:16}},
    {game_id:'g1',gsis_id:'p2',team:'AAA',stats:{rush_attempts:8}},
    {game_id:'g1',gsis_id:'p3',team:'AAA',stats:{rush_attempts:0}},
    {game_id:'g1',gsis_id:'p4',team:'AAA',stats:{rush_attempts:2}},
    {game_id:'g1',gsis_id:'p5',team:'AAA',stats:{rush_attempts:4}},
    {game_id:'g1',gsis_id:'p6',team:'AAA',stats:{rush_attempts:1}}
  ]
});
const hold = mutate => {const x=make();mutate(x);const r=adaptTeamGame(x);assert.equal(r.status,'held');assert.equal(r.rows.length,0);};
test('complete verified game emits halfbacks only; absences and zero preserved',()=>{
  const x=make(), before=JSON.stringify(x), r=adaptTeamGame(x);
  assert.equal(r.status,'ok');assert.equal(r.teamHalfbackCarries,24);
  assert.deepEqual(r.rows.map(a=>[a.playerId,a.played,a.playerCarries,a.teamHalfbackCarries]),[['p1',true,16,24],['p2',true,8,24],['p3',true,0,24],['p7',false,null,24]]);
  assert.ok(r.rows.every(a=>a.verified && a.observedAt==='2026-12-14T12:00:00.000Z'));
  assert.equal(JSON.stringify(x),before);
});
test('missing active halfback or other participant row cannot become zero',()=>{
  hold(x=>{x.stats.splice(2,1);});hold(x=>{x.stats.pop();});
});
test('null, blank, negative, fractional or impossible attempts held',()=>{
  for(const v of [null,'',-1,1.5,99])hold(x=>{x.stats[0].stats.rush_attempts=v;});
});
test('incomplete evidence or ambiguous identity or role or participation held',()=>{
  for(const k of ['complete','identityVerified','classificationVerified','participationVerified'])hold(x=>{x.evidence[k]=false;});
  hold(x=>{x.participants[0].role='RB';});hold(x=>{x.participants[0].played=null;});
});
test('independent team and halfback totals must both match',()=>{
  hold(x=>{x.independentTotal.teamCarries=30;});hold(x=>{x.independentTotal.halfbackCarries=23;});
  hold(x=>{x.independentTotal.sourceId=x.evidence.sourceId;});hold(x=>{x.independentTotal.verified=false;});
});
test('missing or late source timestamp and pre-final observation held',()=>{
  for(const k of ['evidence','independentTotal'])for(const v of [null,cutoff,'2026-12-13T20:00:00Z'])hold(x=>{x[k].observedAt=v;});
});
test('target, future, incomplete, nonregular and wrong-season games held',()=>{
  hold(x=>{x.game.gameId='target';});hold(x=>{x.game.kickoff=cutoff;});hold(x=>{x.game.finalAt=null;});
  hold(x=>{x.game.finalAt=cutoff;});hold(x=>{x.game.type='POST';});hold(x=>{x.game.season=2025;});
});
test('duplicate participant or duplicate stat rejected, even identical',()=>{
  hold(x=>{x.participants.push({...x.participants[0]});});hold(x=>{x.stats.push({...x.stats[0]});});
});
test('wrong team, wrong game and orphan player held',()=>{
  hold(x=>{x.stats[0].team='BBB';});hold(x=>{x.stats[0].game_id='g2';});
  hold(x=>{x.stats[0].gsis_id='unknown';});hold(x=>{x.participants[0].team='BBB';});
  hold(x=>{x.team='CCC';});
});
test('confirmed absence cannot carry nonzero or contradictory stat',()=>{
  hold(x=>{x.stats.push({game_id:'g1',gsis_id:'p7',team:'AAA',stats:{rush_attempts:1}});});
});
test('zero backfield attempts remain a real total but are not a valid share denominator',()=>{
  const x=make();x.stats[0].stats.rush_attempts=0;x.stats[1].stats.rush_attempts=0;
  x.independentTotal.teamCarries=7;x.independentTotal.halfbackCarries=0;
  const r=adaptTeamGame(x);assert.equal(r.status,'ok');assert.equal(r.teamHalfbackCarries,0);
});
