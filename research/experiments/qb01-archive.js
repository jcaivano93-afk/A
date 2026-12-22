'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),zlib=require('node:zlib'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {get}=require('@vercel/blob');
const {history}=require('./qb01-normalize');
const {longest}=require('./qb01-longest');
const pairs=['CIN_CAR','MIA_GB','JAX_HOU','CLE_NYG','BAL_PIT','NO_TB','IND_TEN','ATL_WAS','NYJ_ARI','DAL_LA','DEN_LV','DET_MIN'];
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function read(p,ref){const r=await get(p,{access:'private',token:process.env.BLOB_READ_WRITE_TOKEN,useCache:false});if(r?.statusCode!==200||!r.stream)throw Error('missing blob');const chunks=[];let n=0;for await(const c of r.stream){n+=c.length;if(n>900*1024*1024)throw Error('size limit');chunks.push(Buffer.from(c));}const b=Buffer.concat(chunks);if(ref&&(b.length!==ref.bytes||sha(b)!==ref.sha256))throw Error('digest mismatch');return b;}
function kickoff(g){
 const explicit=g.kickoff_iso||g.kickoff;
 if(typeof explicit==='string'&&/(Z|[+-]\d{2}:\d{2})$/.test(explicit)&&Number.isFinite(Date.parse(explicit)))return explicit;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(g.gameday||'')||!/^([01]\d|2[0-3]):[0-5]\d$/.test(g.gametime||''))return null;
 // Schedule gametime is Eastern; use IANA DST rules, not a fixed offset.
 const local=g.gameday+'T'+g.gametime+':00';
 const base=Date.parse(local+'Z');
 const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const matches=[4,5].map(h=>new Date(base+h*3600000)).filter(d=>fmt.format(d).replace(' ','T')===local);
 return matches.length===1?matches[0].toISOString():null;
}
async function main(){
 const state=JSON.parse(await read('gridiron-edge/state/automation-state.json'));
 const report=[];const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qb-'));
 try{for(const pair of pairs){const id='2026_15_'+pair;try{
 const e=state.frozen[id],ref=e.evidenceArchive,sr=ref.sourceArchive;
 if(ref.pathname!=='gridiron-edge/pregame-evidence/'+encodeURIComponent(id)+'/'+ref.sha256+'.json.gz'||sr.pathname!=='gridiron-edge/pregame-source/'+sr.sha256+'.tar.gz')throw Error('path mismatch');
 const a=JSON.parse(zlib.gunzipSync(await read(ref.pathname,ref)));
 const cutoff=Date.parse(a.targetKickoffIso),mh=sha(Buffer.from(JSON.stringify(a.sourceManifest)));
 if(!Number.isFinite(cutoff)||!(Date.parse(e.frozenAt)<cutoff&&Date.parse(a.capturedAt)<cutoff)||a.game?.game_id!==id||a.pregameCutoff?.targetGameId!==id||Date.parse(a.pregameCutoff?.targetKickoffIso)!==cutoff||a.pregameCutoff?.sourceAsOfKickoff!==true||a.sourceManifest?.ok!==true||Number(a.sourceManifest.season)!==2026||mh!==ref.sourceManifestSha256||mh!==sr.sourceManifestSha256||a.sourceArchive?.sha256!==sr.sha256)throw Error('archive contract');
 for(const k of ['stats_player','pbp','schedules','weekly_rosters'])if(!(Date.parse(a.sourceManifest.sources?.[k]?.fetchedAt)<cutoff))throw Error('source timing');
 const file=path.join(dir,'source.tar.gz');fs.writeFileSync(file,await read(sr.pathname,sr));
 const extract=k=>JSON.parse(execFileSync('tar',['-xOzf',file,'data/'+k+'.json'],{maxBuffer:512*1024*1024}));
 const stats=extract('stats_player').filter(r=>Number(r.season)===2026&&Number(r.week)<15&&r.season_type==='REG');
 const scheduleRows=extract('schedules');
 const schedules=new Map(scheduleRows.map(g=>[g.game_id,{kickoff:kickoff(g)}]));
 const teams=pair.split('_');const players=[...new Set(stats.filter(r=>r.position==='QB'&&teams.includes(r.team)).map(r=>r.player_id))];
 const pbp=extract('pbp');
 const diagnostics={rows:pbp.length,fields:Object.keys(pbp[0]||{}),values:{}};
 for(const k of ['no_play','play_type','two_point_attempt','complete_pass','rush_attempt','lateral_reception','yards_gained','passer_player_id','rusher_player_id','game_id']){
 const counts={};for(const r of pbp){const v=r[k];const key=v===undefined?'undefined':v===null?'null':(['yards_gained','passer_player_id','rusher_player_id','game_id'].includes(k)?typeof v:typeof v+':'+String(v));counts[key]=(counts[key]||0)+1;}diagnostics.values[k]=counts;
 }
 console.log('QB_PBP_DIAGNOSTICS '+id+' '+JSON.stringify(diagnostics));
 const byGame=new Map();
 for(const play of pbp){if(!schedules.has(play.game_id))continue;if(!byGame.has(play.game_id))byGame.set(play.game_id,[]);byGame.get(play.game_id).push(play);}
 const rows=players.map(p=>({playerId:p,history:history(stats,p,a.targetKickoffIso,schedules).map(h=>{
 const plays=byGame.get(h.game_id)||[];
 // Source bytes are authenticated, but completeness is not independently established.
 const provisional=longest(plays,p,h.game_id,plays.length>0);
 return {...h,provisionalLongest:provisional,playByPlayRows:plays.length,longestStatus:'held_pending_completeness_and_official_reconciliation'};
 })}));
 const markets=['passing_yards','passing_tds','completions','attempts','interceptions','rushing_yards','rush_attempts','longest_pass','longest_rush'];
 const summarize=games=>Object.fromEntries(markets.map(k=>{
 const observations=games.map(g=>{
 const vals=g.qbs.map(q=>k.startsWith('longest_')?q.provisionalLongest[k]:q.values[k]);
 return {gameId:g.gameId,value:vals.length&&vals.every(Number.isFinite)?(k.startsWith('longest_')?Math.max(...vals):vals.reduce((a,b)=>a+b,0)):null};
 });
 const valid=observations.map(x=>x.value).filter(Number.isFinite).sort((a,b)=>a-b);
 const n=valid.length;
 return [k,{observations,n,total:games.length,missing:games.length-n,mean:n?valid.reduce((a,b)=>a+b,0)/n:null,median:n?(valid[Math.floor((n-1)/2)]+valid[Math.floor(n/2)])/2:null,status:'provisional_team_qb_aggregate'}];
 }));
 const opponentProfiles=teams.map(defense=>{
 const games=scheduleRows.filter(g=>Number(g.season)===2026&&Number(g.week)<15&&g.game_type==='REG'&&(g.home_team===defense||g.away_team===defense)&&Number.isFinite(Date.parse(kickoff(g)))&&Date.parse(kickoff(g))<cutoff).sort((a,b)=>Date.parse(kickoff(b))-Date.parse(kickoff(a))).map(g=>{
 const opponent=g.home_team===defense?g.away_team:g.home_team;
 const ids=[...new Set(stats.filter(r=>r.game_id===g.game_id&&r.team===opponent&&r.position==='QB').map(r=>r.player_id))];
 const qbs=ids.map(p=>{const h=history(stats.filter(r=>r.game_id===g.game_id),p,a.targetKickoffIso,schedules)[0];return {...h,provisionalLongest:longest(byGame.get(g.game_id)||[],p,g.game_id,(byGame.get(g.game_id)||[]).length>0)};});
 return {gameId:g.game_id,opponent,kickoff:kickoff(g),qbs,status:qbs.length?'provisional':'held_missing_qb_rows'};
 });
 return {defense,season:games,lastFive:games.slice(0,5),allowances:{season:summarize(games),lastFive:summarize(games.slice(0,5))},status:'held_pending_independent_participation_and_stat_reconciliation'};
 });
 console.log('QB_OPPONENT_COVERAGE '+id+' '+JSON.stringify(opponentProfiles.map(p=>({defense:p.defense,season:p.season.length,lastFive:p.lastFive.length,missing:p.season.filter(g=>!g.qbs.length).length}))));
 const rosterRows=extract('weekly_rosters');
 const rosterEvidence=rosterRows.filter(r=>Number(r.season)===2026&&Number(r.week)===15&&teams.includes(r.team)&&r.position==='QB');
 const comparisons=rows.map(p=>{
 const team=p.history[0]?.team;
 const defense=teams.includes(team)?teams.find(t=>t!==team):null;
 const profile=opponentProfiles.find(x=>x.defense===defense);
 const windows={season:p.history,lastFive:p.history.slice(0,5)};
 const marketsCompared=Object.fromEntries(markets.map(k=>[k,Object.fromEntries(Object.entries(windows).map(([window,records])=>{
 const observations=records.map(h=>({gameId:h.game_id,value:k.startsWith('longest_')?h.provisionalLongest[k]:h.values[k]}));
 const vals=observations.map(x=>x.value).filter(Number.isFinite).sort((a,b)=>a-b);
 const n=vals.length;
 return [window,{observations,n,missing:records.length-n,mean:n?vals.reduce((a,b)=>a+b,0)/n:null,median:n?(vals[Math.floor((n-1)/2)]+vals[Math.floor(n/2)])/2:null,opponent:profile?.allowances[window][k]??null}];
 }))]));
 const rosterMatches=rosterEvidence.filter(r=>[r.player_id,r.gsis_id].includes(p.playerId)).map(r=>({team:r.team,week:r.week,position:r.position,status:r.status,name:r.full_name||r.player_name||null}));
 if(!defense||rosterMatches.length!==1||rosterMatches[0].team!==team)console.log('QB_ROSTER_HOLD '+JSON.stringify({id,playerId:p.playerId,historicalTeam:team,rosterMatches}));
 return {playerId:p.playerId,historicalTeam:team,defense,rosterMatches,markets:marketsCompared,status:'held_pending_current_team_identity_actual_appearances_and_market_origin'};
 });
 console.log('QB_COMPARISON_COVERAGE '+id+' '+JSON.stringify({candidates:comparisons.length,matched:comparisons.filter(p=>p.defense).length}));
 report.push({id,opponentProfiles,comparisons,status:'provisional_stats_only',sourceSha256:sr.sha256,diagnostics,players:rows,holds:['participation','identity','longest_play_completeness','opponent_allowances','market_origin']});
 }catch(err){report.push({id,status:'held',reason:String(err.message)});}}}finally{fs.rmSync(dir,{recursive:true,force:true});}
 const assert=require('node:assert/strict');
 let summaries=0,observations=0,missing=0;
 for(const matchup of report){if(matchup.status==='held')continue;assert.equal(matchup.opponentProfiles.length,2);
 for(const p of matchup.opponentProfiles){assert.equal(p.lastFive.length,5);assert.deepEqual(p.lastFive,p.season.slice(0,5));
 for(const window of ['season','lastFive']){assert.equal(Object.keys(p.allowances[window]).length,9);
 for(const [market,s] of Object.entries(p.allowances[window])){
 assert.equal(s.total,p[window].length);assert.equal(s.observations.length,s.total);
 const values=[];
 for(let i=0;i<s.total;i++){const g=p[window][i],o=s.observations[i];assert.equal(o.gameId,g.gameId);
 let expected=null;const raw=g.qbs.map(q=>market.startsWith('longest_')?q.provisionalLongest[market]:q.values[market]);
 if(raw.length&&raw.every(Number.isFinite))expected=market.startsWith('longest_')?raw.reduce((a,b)=>a>b?a:b):raw.reduce((a,b)=>a+b,0);
 assert.equal(o.value,expected);if(expected!==null)values.push(expected);}
 values.sort((a,b)=>a-b);assert.equal(s.n,values.length);assert.equal(s.missing,s.total-s.n);
 assert.equal(s.mean,values.length?values.reduce((a,b)=>a+b,0)/values.length:null);
 assert.equal(s.median,values.length?(values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2:null);
 summaries++;observations+=s.total;missing+=s.missing;
 }}}}
 if(!report.some(r=>r.status==='held'))assert.equal(summaries,432);
 console.log('QB_ALLOWANCE_VALIDATION '+JSON.stringify({summaries,observations,missing}));
 fs.mkdirSync('research-output',{recursive:true});fs.writeFileSync('research-output/qb-week15-provisional.json',JSON.stringify(report,null,2));if(report.some(r=>r.status==='held'))process.exitCode=1;
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
