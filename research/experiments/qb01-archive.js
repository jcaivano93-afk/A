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
 for(const k of ['stats_player','pbp','schedules'])if(!(Date.parse(a.sourceManifest.sources?.[k]?.fetchedAt)<cutoff))throw Error('source timing');
 const file=path.join(dir,'source.tar.gz');fs.writeFileSync(file,await read(sr.pathname,sr));
 const extract=k=>JSON.parse(execFileSync('tar',['-xOzf',file,'data/'+k+'.json'],{maxBuffer:512*1024*1024}));
 const stats=extract('stats_player').filter(r=>Number(r.season)===2026&&Number(r.week)<15&&r.season_type==='REG');
 const schedules=new Map(extract('schedules').map(g=>[g.game_id,{kickoff:kickoff(g)}]));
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
 report.push({id,status:'provisional_stats_only',sourceSha256:sr.sha256,diagnostics,players:rows,holds:['participation','identity','longest_play_completeness','opponent_allowances','market_origin']});
 }catch(err){report.push({id,status:'held',reason:String(err.message)});}}}finally{fs.rmSync(dir,{recursive:true,force:true});}
 fs.mkdirSync('research-output',{recursive:true});fs.writeFileSync('research-output/qb-week15-provisional.json',JSON.stringify(report,null,2));if(report.some(r=>r.status==='held'))process.exitCode=1;
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
