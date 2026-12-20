'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const R=require('./comparative-prop-ranking');
function fixture(){
  const scheduleByGame={},statsByGame={},pbpByGame={},fullGames=[];
  for(let i=1;i<=5;i++){
    const game_id='g'+i;
    scheduleByGame[game_id]={week:i,kickoff_iso:'2026-09-'+String(i+10).padStart(2,'0')+'T00:00:00Z',home_team:'BUF',away_team:'OPP',home_score:10,away_score:20};
    statsByGame[game_id]=[{game_id,gsis_id:'comparable',team:'OPP',position:'WR',stats:{targets:6,receiving_yards:60+i}}];
    fullGames.push({game_id,stats:{targets:i+3}});
  }
  const candidates=Array.from({length:12},(_,i)=>({player:{gsis_id:'p'+i,team:'CHI',position:'WR',full_name:'P'+i},prop:'receiving_yards',usualNumber:50,
    recommendedSide:i===1?'under':'over',last5:[35,40,50,60,70],evidence:{over:{recent:{wilsonLower:0.5-i/100}},under:{recent:{wilsonLower:0.49}}}}));
  return {gameId:'target',week:6,homeTeam:'BUF',awayTeam:'CHI',kickoff:'2026-10-01T00:00:00Z',cutoff:{eligibleGameIds:Object.keys(scheduleByGame)},candidates,
    studyPlayers:Object.fromEntries(candidates.map(c=>[c.player.gsis_id,{fullGames}])),scheduleByGame,statsByGame,pbpByGame};
}
const actual=({statRow,prop})=>statRow.stats[prop];
test('same pool for every method, fixed side, 10 maximum, reproducible, no outcome access',()=>{
  const ctx=fixture(), ledger=R.buildLedger(ctx,actual);
  assert.equal(ledger.rows.length,12);
  for(const ids of Object.values(ledger.selections)){assert.equal(ids.length,10);assert.equal(new Set(ids).size,10);assert.ok(ids.every(k=>ledger.rows.some(c=>c.key===k)));}
  assert.deepEqual(ledger,R.buildLedger(ctx,actual));
  const over=ledger.rows.find(c=>c.playerId==='p0'),under=ledger.rows.find(c=>c.playerId==='p1');
  assert.ok(over.features.trend.score>0);assert.ok(under.features.trend.score<0);
  assert.equal(over.features.opponent.score,1);assert.equal(under.features.opponent.score,-1);
  const outcomes=ledger.rows.map(c=>({...c,candidateRank:c.baselineRank,actual:60,outcomes:{model_recommended:{status:'hit'}}}));
  const before=R.digest(ledger);
  const grades=R.gradeLedger(ledger,outcomes);
  outcomes[0].actual=0;outcomes[0].outcomes.model_recommended.status='miss';
  assert.notDeepEqual(grades,R.gradeLedger(ledger,outcomes));assert.equal(R.digest(ledger),before);
  assert.equal(R.report([{ledger,grades}]).methods.baseline[10].hits,10);
});
test('reject target/future or mislinked inputs',()=>{
  for(const change of [c=>c.statsByGame.target=[],c=>c.studyPlayers.p0.fullGames.push({game_id:'target'}),
    c=>c.scheduleByGame.g1.week=6,c=>c.statsByGame.g1[0].game_id='target']){
    const ctx=fixture();change(ctx);assert.throws(()=>R.buildLedger(ctx,actual),/Ineligible|Future/);
  }
});
test('unknowns do not become zero; comparable selection cannot choose by result',()=>{
  const ctx=fixture();ctx.candidates=ctx.candidates.slice(0,1);ctx.candidates[0].last5[2]=null;
  ctx.statsByGame.g5.push({game_id:'g5',gsis_id:'aaa',team:'OPP',position:'WR',stats:{targets:6,receiving_yards:null}});
  const l=R.buildLedger(ctx,actual);assert.equal(l.rows[0].features.trend.score,null);assert.equal(l.rows[0].features.margin.score,null);
  assert.equal(l.rows[0].features.opponent.observations[0].playerId,'aaa');assert.equal(l.rows[0].features.opponent.observations[0].status,'missing');
  for(const ids of Object.values(l.selections)) assert.equal(ids.length,1);
  assert.equal(R.opportunity('receiving_yards',{}),null);
  assert.equal(R.opportunity('receiving_yards',{targets:0}),0);
});
test('empty or missing evidence does not fabricate a hit rate; duplicate pool rejected',()=>{
  const ctx=fixture();ctx.candidates=[];const ledger=R.buildLedger(ctx,actual);
  assert.equal(R.report([{ledger,grades:[]}]).methods.baseline[10].hitRate,null);
  ctx.candidates=[fixture().candidates[0],fixture().candidates[0]];assert.throws(()=>R.buildLedger(ctx,actual),/Duplicate/);
});
test('push and unknown grades excluded from hits/misses and explicitly counted',()=>{
  const ledger=R.buildLedger(fixture(),actual);
  const grades=ledger.rows.map((r,i)=>({key:r.key,status:i===0?'push':i===1?'missing_actual':'hit'}));
  const result=R.report([{ledger,grades}]).methods.baseline[3];
  assert.equal(result.hits,1);assert.equal(result.pushes,1);assert.equal(result.missing,1);assert.equal(result.graded,1);
});
