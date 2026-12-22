'use strict';
// Research-only normalization. No identity, participation or market verification implied.
const fields = {passing_yards:'passing_yards',passing_tds:'passing_tds',completions:'completions',attempts:'attempts',interceptions:'passing_interceptions',rushing_yards:'rushing_yards',rush_attempts:'carries'};
function number(v) { return (typeof v==='number'||(typeof v==='string'&&v.trim()!==''))&&Number.isFinite(Number(v))?Number(v):null; }
function normalize(row) {
 if (!row.player_id || !row.game_id || row.position!=='QB') throw Error('Invalid QB record');
 return {player_id:row.player_id,game_id:row.game_id,team:row.team,identity_status:'unverified',participation_status:'unverified',values:{...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,number(row[v])])),longest_pass:null,longest_rush:null}};
}
function history(rows, player, cutoff, schedules) {
 const seen=new Set();
 return rows.filter(r=>r.player_id===player&&r.position==='QB').map(r=>{
 const s=schedules.get(r.game_id);
 if (!s || !Number.isFinite(Date.parse(s.kickoff)) || !Number.isFinite(Date.parse(cutoff))) throw Error('Missing valid kickoff');
 return {row:r,time:Date.parse(s.kickoff)};
 }).filter(x=>x.time<Date.parse(cutoff)).sort((a,b)=>b.time-a.time).map(({row})=>{
 if(seen.has(row.game_id))throw Error('Duplicate player-game');seen.add(row.game_id);return normalize(row);
 });
}
module.exports={normalize,history,number};
if(require.main===module){
 const assert=require('node:assert/strict');
 const row={player_id:'p',game_id:'g',position:'QB',passing_yards:0,passing_interceptions:'2',carries:''};
 const n=normalize(row);assert.equal(n.values.passing_yards,0);assert.equal(n.values.interceptions,2);assert.equal(n.values.rush_attempts,null);assert.equal(n.values.longest_rush,null);
 const s=new Map([['g',{kickoff:'2026-12-01T18:00:00Z'}]]);
 assert.equal(history([row],'p','2026-12-01T18:00:00Z',s).length,0);
 assert.equal(history([row],'p','2026-12-02T18:00:00Z',s).length,1);
 assert.throws(()=>history([row,row],'p','2026-12-02T18:00:00Z',s),/Duplicate/);
 console.log('QB normalization self-tests passed');
}
