'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {rankCandidates}=require('../../candidate-ranking');
const {compareMethods}=require('./rb01-comparative-scoring');
const make=(id,side='over',recent=.4,season=.5)=>({
 candidateId:id,player:{gsis_id:id,full_name:id},prop:'rush_attempts',recommendedSide:side,usualNumber:19.5,
 evidence:{[side]:{recent:{wilsonLower:recent,rate:.8,n:5},season:{wilsonLower:season,rate:.7,n:10}}},
 experimental:{verified:true,workload:{status:'ok',earlierShare:.4,recentShare:.6,earlier:{teamHalfbackCarries:90},recent:{teamHalfbackCarries:50}},team:{status:'ok',fiveGameMean:30},opponent:{quality:{status:'ok',attemptsResidualMean:4}},historicalAttempts:[10,12,14,16,18]}
});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
test('A and zero-adjustment control preserve exact original seven-level ordering',()=>{
 const rows=[make('a','over',.4,.3),make('b','over',.4,.6),make('c','under',.5,.1)];
 const r=compareMethods(rows);const expected=rankCandidates(rows).map(x=>x.candidateId);
 assert.deepEqual(r.A.map(x=>x.candidateId),expected);assert.deepEqual(r.zero.map(x=>x.candidateId),expected);
});
test('fixed B C D estimates use distinct team windows and opponent residual',()=>{
 const r=compareMethods([make('a')]);near(r.B[0].estimate,19.6);near(r.C[0].estimate,21);near(r.D[0].estimate,22.4);
});
test('score increment respects over and under direction and sample standard deviation',()=>{
 const r=compareMethods([make('a'),make('b','under')]);
 const expected=.1*Math.tanh((22.4-19.5)/Math.sqrt(10));
 near(r.D.find(x=>x.candidateId==='a').score,.4+expected);
 near(r.D.find(x=>x.candidateId==='b').score,.4-expected);
});
test('common eligible population holds missing features and keeps baseline coverage separate',()=>{
 const a=make('a'),b=make('b');b.experimental.opponent.quality={status:'held'};
 const r=compareMethods([a,b]);assert.equal(r.baselineAll.length,2);
 for(const k of ['A','zero','B','C','D'])assert.deepEqual(r[k].map(x=>x.candidateId),['a']);
 assert.equal(r.held[0].candidateId,'b');
});
test('clamp share and defensive volume; no negative carries',()=>{
 const a=make('a');a.experimental.workload.earlierShare=0;a.experimental.workload.recentShare=.9;
 a.experimental.opponent.quality.attemptsResidualMean=-100;
 const r=compareMethods([a]);near(r.C[0].estimate,30);near(r.D[0].estimate,0);
});
test('unknown historical attempts and unverified evidence held, not neutral',()=>{
 for(const patch of [{verified:false},{historicalAttempts:[1,2,3,4,null]},{historicalAttempts:[1,2,3,4,-1]}]){
 const a=make('a');Object.assign(a.experimental,patch);assert.equal(compareMethods([a]).A.length,0);
 }
});
test('constant historical attempts use standard deviation floor of one',()=>{
 const a=make('a');a.experimental.historicalAttempts=[10,10,10,10,10];
 near(compareMethods([a]).D[0].score,.4+.1*Math.tanh(22.4-19.5));
});
test('no mutation, threshold or side changes, no probability claim',()=>{
 const a=make('a','under'),before=JSON.stringify(a);const r=compareMethods([a]);
 assert.equal(JSON.stringify(a),before);
 for(const k of ['A','zero','B','C','D']){assert.equal(r[k][0].usualNumber,19.5);assert.equal(r[k][0].recommendedSide,'under');assert.equal(Object.hasOwn(r[k][0],'probability'),false);}
});
test('duplicate candidate IDs fail closed',()=>{
 assert.equal(compareMethods([make('a'),make('a')]).status,'held');
});
test('equal experimental scores retain baseline order',()=>{
 const r=compareMethods([make('a','over',.4,.3),make('b','over',.4,.6)]);
 assert.deepEqual(r.D.map(x=>x.candidateId),['b','a']);
});
