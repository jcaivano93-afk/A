'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./comparative-prop-v2'),R=require('./comparative-prop-ranking');
const actual=({statRow,prop})=>statRow.stats[prop];
function fixture(){
  const scheduleByGame={},statsByGame={},pbpByGame={},snapsByGame={},fullGames=[];
  for(let i=1;i<=5;i++){
    const game_id='g'+i;
    scheduleByGame[game_id]={week:i,kickoff_iso:'2026-09-'+(10+i)+'T00:00:00Z',home_team:'BUF',away_team:'CHI',home_score:10,away_score:20};
    const stats={attempts:30+i,completions:20+i,passing_yards:230+i*10,passing_tds:i%3,interceptions:i%2,rush_attempts:5,rushing_yards:20+i,rushing_tds:i%2,anytime_td:i%2};
    statsByGame[game_id]=[{game_id,gsis_id:'p',team:'CHI',position:'QB',stats}];
    pbpByGame[game_id]=[];snapsByGame[game_id]=[{game_id,gsis_id:'p',offense_snaps:60}];fullGames.push({game_id,stats});
  }
  const p={gsis_id:'p',team:'CHI',position:'QB',full_name:'Player',injury:{status:'available'},playerAudit:{reviewRequired:false,hardOut:false}};
  return {gameId:'target',week:6,kickoff:'2026-10-01T00:00:00Z',homeTeam:'BUF',awayTeam:'CHI',cutoff:{eligibleGameIds:Object.keys(scheduleByGame)},
    scheduleByGame,statsByGame,pbpByGame,snapsByGame,studyPlayers:{p:{fullGames}},eligiblePlayers:[p]};
}
test('counting and combined markets included, longest with missing play-by-play held',()=>{
 const ctx=fixture(),cs=V.generateCandidates(ctx,actual);
 for(const p of ['attempts','passing_tds','completions','interceptions','pass_rush_yards','rushing_tds','anytime_td'])assert.ok(cs.some(c=>c.prop===p),p);
 assert.ok(!cs.some(c=>c.prop.startsWith('longest')));
 assert.ok(cs.find(c=>c.prop==='anytime_td').recommendedSide==='over');
 assert.ok(cs.find(c=>c.prop==='pass_rush_yards').last5.every(Number.isFinite));
 assert.equal(V.verifiedActual(actual,{prop:'pass_rush_yards',statRow:{stats:{passing_yards:200,rushing_yards:null}}}),null);
});
test('duplicate and missing records are not zero and availability holds cannot pass',()=>{
 const ctx=fixture();ctx.statsByGame.g1.push(ctx.statsByGame.g1[0]);ctx.statsByGame.g2=[];
 assert.equal(V.generateCandidates(ctx,actual).length,0);
 const c=fixture();c.eligiblePlayers[0].injury.status='questionable';assert.equal(V.generateCandidates(c,actual).length,0);
 const d=fixture();d.statsByGame.target=[];assert.throws(()=>V.generateCandidates(d,actual),/Ineligible/);
});
test('season side break and abstention keep scorer yes-only',()=>{
 const row={evidence:{over:{recent:{hits:2},season:{hits:2}},under:{recent:{hits:2},season:{hits:6}}},
 recommendedSide:'over',features:{opponent:{score:-1}}};
 assert.equal(V.policySide(row,'original_tie_over'),'over');
 assert.equal(V.policySide(row,'season_tie'),'under');
 assert.equal(V.policySide(row,'season_abstain_opponent_support'),'under');
 assert.equal(V.policySide(row,'recent_abstain'),null);
 assert.equal(V.policySide({...row,marketType:'scorer_yes_only'},'season_tie'),null);
 row.evidence.over.season.hits=6;assert.equal(V.policySide(row,'season_tie_abstain'),null);
});
test('pre-outcome policy ledger grades without mutating and tracks same identity baseline',()=>{
 const ctx=fixture();ctx.candidates=V.generateCandidates(ctx,actual);const l=V.buildLedger(ctx,actual),before=R.digest(l);
 const grades=l.rows.map(r=>({key:r.key,actual:r.referenceThreshold+1,status:r.recommendedSide==='over'?'hit':'miss'}));
 const policies=V.gradePolicies(l,grades),summary=V.summarize([{ledger:l,grades,policies}]);
 for(const m of V.POLICIES)assert.equal(summary.methods[m].all.selected,policies[m].length);
 assert.equal(R.digest(l),before);assert.equal(V.grade(null,0.5,'under'),'missing_actual');
 assert.equal(V.grade(2,2,'over'),'push');
});
test('sacks only on defense; kicking field goals only; no returns',()=>{
 for(const p of ['DL','LB','DB'])assert.deepEqual(V.MARKET_SCOPE[p],['sacks']);
 assert.deepEqual(V.MARKET_SCOPE.K,['fg_made']);
 assert.ok(Object.values(V.MARKET_SCOPE).flat().every(p=>!p.includes('return')));
});
