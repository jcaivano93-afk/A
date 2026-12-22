'use strict';
const assert=require('node:assert/strict');
function allowance(games,market){
 const individual=games.flatMap(g=>g.qbs.map(q=>({gameId:g.gameId,playerId:q.playerId,value:Number.isFinite(q.values[market])?q.values[market]:null})));
 const aggregate=games.map(g=>{const v=g.qbs.map(q=>q.values[market]);return {gameId:g.gameId,value:v.length&&v.every(Number.isFinite)?(market.startsWith('longest_')?Math.max(...v):v.reduce((a,b)=>a+b,0)):null};});
 return {individual,aggregate};
}
function netPassing(gross,sackLoss){return Number.isFinite(gross)&&Number.isFinite(sackLoss)?gross-sackLoss:null;}
if(require.main===module){
 const fixture=require('../2026/week15/qb-official-miami-gamebook-v1.json');
 assert.equal(netPassing(fixture.values.passing_yards,fixture.sackYards),80);
 assert.equal(fixture.values.passing_yards,110);
 assert.equal(fixture.eligibleAsWeek15PregameInput,false);
 const games=[{gameId:'synthetic',qbs:[{playerId:'a',values:{passing_yards:100,longest_pass:30}},{playerId:'b',values:{passing_yards:50,longest_pass:40}}]}];
 assert.deepEqual(allowance(games,'passing_yards').individual.map(x=>x.value),[100,50]);
 assert.equal(allowance(games,'passing_yards').aggregate[0].value,150);
 assert.equal(allowance(games,'longest_pass').aggregate[0].value,40);
 delete games[0].qbs[1].values.passing_yards;
 assert.equal(allowance(games,'passing_yards').aggregate[0].value,null);
 assert.equal(allowance(games,'passing_yards').individual[1].value,null);
 assert.equal(netPassing(110,null),null);
 console.log('QB_ALLOWANCE_UNIT_PASS');
}
module.exports={allowance,netPassing};
