'use strict';
// Longest-play evidence is provisional until source completeness and participation are verified.
const {number}=require('./qb01-normalize');
function longest(rows,player,game,complete=false){
 const result={longest_pass:null,longest_rush:null};
 if(!complete)return result;
 const seen=new Set();
 const values={longest_pass:[],longest_rush:[]};
 const holds=new Set();
 for(const r of rows){
 if(r.game_id!==game)continue;
 const pass=r.passer_player_id===player&&number(r.complete_pass)===1;
 const rush=(r.rusher_player_id===player||r.runner_player_id===player)&&number(r.rush_attempt)===1;
 if(!pass&&!rush)continue;
 if(!r.play_id||seen.has(String(r.play_id)))throw Error('Missing or duplicate play ID');
 seen.add(String(r.play_id));
 if(number(r.no_play)===1||r.play_type==='no_play'||number(r.two_point_attempt)===1)continue;
 for(const [key,match] of [['longest_pass',pass],['longest_rush',rush]]){
 if(!match)continue;
 if(!((number(r.no_play)===0)||(r.no_play===undefined&&((key==='longest_pass'&&r.play_type==='pass')||(key==='longest_rush'&&['run','qb_kneel'].includes(r.play_type)))))||number(r.two_point_attempt)!==0||number(r.yards_gained)===null||number(r.lateral_reception)===1){holds.add(key);
 console.log('QB_LONGEST_HOLD '+JSON.stringify({game,player,key,play_id:r.play_id,play_type:r.play_type,no_play:r.no_play,two_point_attempt:r.two_point_attempt,yards_gained:r.yards_gained,lateral_reception:r.lateral_reception,passing_yards:r.passing_yards,rushing_yards:r.rushing_yards,description:r.desc}));
 continue;}
 values[key].push(number(r.yards_gained));
 }
 }
 for(const key of Object.keys(result))if(!holds.has(key)&&values[key].length)result[key]=Math.max(...values[key]);
 return result;
}
module.exports={longest};
if(require.main===module){
 const assert=require('node:assert/strict');
 const p={game_id:'g',play_id:1,passer_player_id:'p',complete_pass:1,no_play:0,two_point_attempt:0,yards_gained:15};
 const r={game_id:'g',play_id:2,rusher_player_id:'p',rush_attempt:1,no_play:0,two_point_attempt:0,yards_gained:-2};
 assert.deepEqual(longest([p,r],'p','g',true),{longest_pass:15,longest_rush:-2});
 assert.equal(longest([p],'p','g').longest_pass,null);
 assert.equal(longest([p,{...p,play_id:3,no_play:1,yards_gained:99}],'p','g',true).longest_pass,15);
 assert.equal(longest([{...p,no_play:null}],'p','g',true).longest_pass,null);
 assert.equal(longest([{...r,two_point_attempt:1}],'p','g',true).longest_rush,null);
 assert.throws(()=>longest([p,p],'p','g',true),/duplicate/);
 assert.equal(longest([{...p,no_play:undefined,play_type:'pass'}],'p','g',true).longest_pass,15);
 assert.equal(longest([{...p,no_play:undefined,play_type:'no_play'}],'p','g',true).longest_pass,null);
 assert.equal(longest([{...p,no_play:undefined,play_type:''}],'p','g',true).longest_pass,null);
 assert.equal(longest([{...r,no_play:undefined,play_type:'run'}],'p','g',true).longest_rush,-2);
 console.log('QB longest-play self-tests passed');
}
