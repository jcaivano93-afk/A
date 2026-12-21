'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { opponentOpportunity } = require('./rb01-opponent-opportunity');

const opts = { defense:'DEF', cutoff:'2026-12-20T18:00:00Z', expectedGameIds:['g0','g1','g2','g3','g4'] };
const make = () => [30,15,25,20,10].map((attempts,i)=>{
  const kickoff=new Date(Date.UTC(2026,10,1+i*7,18)).toISOString();
  return {gameId:'g'+i, defense:'DEF', offense:'OFF'+i, kickoff,
    finalAt:new Date(Date.UTC(2026,10,1+i*7,21)).toISOString(),
    observedAt:new Date(Date.UTC(2026,10,2+i*7,18)).toISOString(),
    verified:true, halfbackAttempts:attempts, halfbackRushYards:[100,100,80,90,30][i],
    offenseBaseline:{attemptsMean:20, yardsPerCarry:4, games:5, verified:true,
      observedAt:new Date(Date.UTC(2026,10,1+i*7,12)).toISOString(), excludedGameIds:['g'+i]},
    front:{verified:true,observedAt:new Date(Date.UTC(2026,10,1+i*7,12)).toISOString(),availableIds:['d1','d2']}
  };
});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
test('raw volume and pooled efficiency are distinct',()=>{
 const x=opponentOpportunity(make(),opts);assert.equal(x.status,'ok');
 assert.equal(x.raw.attempts,100);assert.equal(x.raw.yards,400);
 near(x.raw.attemptsMean,20);near(x.raw.yardsMean,80);near(x.raw.yardsPerCarry,4);
 assert.equal(x.raw.games,5);
});
test('equal yardage does not imply equal opportunity or efficiency',()=>{
 const x=opponentOpportunity(make(),opts);
 assert.equal(x.raw.perGame[0].attempts,30);assert.equal(x.raw.perGame[1].attempts,15);
 near(x.raw.perGame[0].yardsPerCarry,100/30);near(x.raw.perGame[1].yardsPerCarry,100/15);
});
test('opponent quality uses pregame expectations for each historical opponent',()=>{
 const x=opponentOpportunity(make(),opts);assert.equal(x.quality.status,'ok');
 near(x.quality.attemptsResidualMean,0);near(x.quality.yardsPerCarryResidual,0);
 const r=make();r[0].offenseBaseline.attemptsMean=30;
 near(opponentOpportunity(r,opts).quality.attemptsResidualMean,-2);
});
test('target-game or late opponent baseline held separately from raw totals',()=>{
 for(const patch of [{observedAt:opts.cutoff},{observedAt:make()[0].kickoff},{verified:false},{excludedGameIds:[]},{games:0}]){
 const r=make();Object.assign(r[0].offenseBaseline,patch);
 const x=opponentOpportunity(r,opts);assert.equal(x.status,'ok');assert.equal(x.quality.status,'held');assert.equal(x.raw.attempts,100);
 }
});
test('missing prior opponent baseline never becomes neutral adjustment',()=>{
 const r=make();delete r[0].offenseBaseline;
 const x=opponentOpportunity(r,opts);assert.equal(x.quality.status,'held');assert.equal(x.raw.games,5);
});
test('front change reported as context not numerical multiplier',()=>{
 const currentFront={verified:true,observedAt:'2026-12-20T16:30:00Z',availableIds:['d1','d3']};
 const x=opponentOpportunity(make(),{...opts,currentFront});
 assert.equal(x.personnel.status,'ok');assert.deepEqual(x.personnel.removedIds,['d2']);assert.deepEqual(x.personnel.addedIds,['d3']);
 assert.equal(Object.hasOwn(x.personnel,'multiplier'),false);
});
test('unknown or late current front stays held without changing raw allowance',()=>{
 for(const currentFront of [undefined,{verified:false,observedAt:'2026-12-20T16:30:00Z',availableIds:[]},{verified:true,observedAt:opts.cutoff,availableIds:[]}]) {
 const x=opponentOpportunity(make(),{...opts,currentFront});assert.equal(x.personnel.status,'held');assert.equal(x.raw.attempts,100);
 }
});
test('missing expected game, duplicate game and wrong defense held',()=>{
 const r=make();assert.equal(opponentOpportunity(r.slice(1),opts).status,'held');
 assert.equal(opponentOpportunity([...r,r[0]],opts).status,'held');
 r[0].defense='OTHER';assert.equal(opponentOpportunity(r,opts).status,'held');
});
test('invalid counts and late raw observations held',()=>{
 for(const patch of [{halfbackAttempts:null},{halfbackAttempts:-1},{halfbackAttempts:1.5},{halfbackRushYards:null},{observedAt:opts.cutoff},{verified:false},{finalAt:null}]){
 const r=make();Object.assign(r[0],patch);assert.equal(opponentOpportunity(r,opts).status,'held');
 }
});
test('zero attempts and zero yards preserved; efficiency undefined when denominator zero',()=>{
 const r=make().map(x=>({...x,halfbackAttempts:0,halfbackRushYards:0}));
 const x=opponentOpportunity(r,opts);assert.equal(x.status,'ok');assert.equal(x.raw.attempts,0);assert.equal(x.raw.yardsPerCarry,null);
});
test('negative rushing yards legitimate; zero attempts with nonzero yards invalid',()=>{
 const r=make();r[0].halfbackRushYards=-5;assert.equal(opponentOpportunity(r,opts).status,'ok');
 r[0].halfbackAttempts=0;assert.equal(opponentOpportunity(r,opts).status,'held');
});
test('chronological order, no mutation, no future game in expected window',()=>{
 const r=make().reverse(),before=JSON.stringify(r);
 assert.deepEqual(opponentOpportunity(r,opts).raw.perGame.map(x=>x.gameId),opts.expectedGameIds);
 assert.equal(JSON.stringify(r),before);
 r[0].kickoff=opts.cutoff;assert.equal(opponentOpportunity(r,opts).status,'held');
});
