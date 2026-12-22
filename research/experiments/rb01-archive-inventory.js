'use strict';
// Read-only research inventory: no put/delete, no production initialization.
const {get}=require('@vercel/blob');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const zlib=require('node:zlib');
const {execFileSync}=require('node:child_process');
const token=process.env.BLOB_READ_WRITE_TOKEN;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const timestamp=v=>typeof v==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(v)?Date.parse(v):NaN;
const validDigest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const report={schemaVersion:1,generatedAt:new Date().toISOString(),status:'inventory_only',objects:{},weeks:{},games:[],unmatchedFrozenIds:[],warnings:[]};
const limit=900*1024*1024;
const selections=[];
const marketCounts={};
const list=p=>Array.isArray(p?.candidateProps)&&p.candidateProps.length?p.candidateProps:(p?[p]:[]);
const fields=c=>({playerId:c?.player?.gsis_id??c?.playerId??null,player:c?.player?.full_name??c?.player?.name??c?.player?.display_name??(typeof c?.player==='string'?c.player:null),team:c?.player?.team??c?.team??null,position:c?.player?.position??c?.position??null,prop:c?.prop??null,market:c?.market??null,threshold:c?.usualNumber??null,side:c?.recommendedSide??null,rank:c?.historicalEvidenceRank??null});
const candidateKey=c=>JSON.stringify(fields(c));
async function read(name,max=limit){
 const r=await get(name,{access:'private',token,useCache:false});
 if(!r||r.statusCode!==200||!r.stream)throw Error('unavailable');
 const reader=r.stream.getReader();let n=0;const chunks=[];
 try{for(;;){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>max)throw Error('size_limit');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(chunks,n);
}
async function latest(name,max){
 try{const b=await read(name,max);report.objects[name]={status:'retrieved',bytes:b.length,sha256:sha(b)};return b;}
 catch{report.objects[name]={status:'unavailable_or_oversize'};return null;}
}
function parse(b){return JSON.parse(b.toString('utf8'));}
function extractJson(archive,entry){return parse(execFileSync('tar',['-xOzf',archive,entry],{maxBuffer:256*1024*1024}));}
function verifiedRef(ref,pathname){return ref&&validDigest(ref.sha256)&&Number.isSafeInteger(ref.bytes)&&ref.bytes>0&&ref.bytes<=limit&&ref.pathname===pathname;}
async function checkRef(ref){const b=await read(ref.pathname,ref.bytes);if(b.length!==ref.bytes||sha(b)!==ref.sha256)throw Error('integrity_mismatch');return b;}
function week(w){return report.weeks[w]||=( {scheduled:0,scored:0,frozenEntries:0,withPick:0,candidates:0,rushAttemptCandidates:0,archiveRefs:0,byteVerifiedPregameArchives:0,fullyVerifiedPredictions:0,authenticatedMarketThresholds:0});}
async function main(){
 if(!token)throw Error('Storage credential unavailable');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rb01-inventory-'));
 try{
  const raw=await latest('gridiron-edge/raw-data.tar.gz');
  const stateBytes=await latest('gridiron-edge/state/automation-state.json',64*1024*1024);
  const gaps=await latest('gridiron-edge/state/gaps-state.json',64*1024*1024);
  const snapshot=await latest('gridiron-edge/snapshot.json.gz',128*1024*1024);
  if(gaps){const g=parse(gaps);report.gaps={searchRecords:Array.isArray(g.searchLog)?g.searchLog.length:null};}
  if(snapshot){const s=parse(zlib.gunzipSync(snapshot,{maxOutputLength:256*1024*1024}));report.snapshot={topLevelEntries:Object.keys(s).length};}
  if(!raw||!stateBytes){report.status='incomplete_required_objects';return;}
  const archive=path.join(dir,'raw.tar.gz');fs.writeFileSync(archive,raw);
  const schedule=extractJson(archive,'data/schedules.json'),manifest=extractJson(archive,'data/manifest.json');
  const stats=extractJson(archive,'data/stats_player.json');
  if(!Array.isArray(schedule)||!Array.isArray(stats))throw Error('invalid_data_shape');
  const state=parse(stateBytes),frozen=state.frozen;
  if(!frozen||typeof frozen!=='object'||Array.isArray(frozen))throw Error('invalid_frozen_state');
  report.manifest={season:manifest.season,ok:manifest.ok,finishedAt:manifest.finishedAt,sources:Object.fromEntries(Object.entries(manifest.sources||{}).map(([k,v])=>[k,{rows:v.rows??null,fetchedAt:v.fetchedAt??null}]))};
  const statCounts=new Map();for(const r of stats){if(Number(r.season)!==2026)continue;const k=String(r.game_id);statCounts.set(k,(statCounts.get(k)||0)+1);}
  const games=schedule.filter(g=>Number(g.season)===2026&&String(g.season_type||g.game_type)==='REG'&&Number(g.week)>=1&&Number(g.week)<=18);
  const ids=new Set(),sourceCache=new Map();
  for(const g of games){
   const id=String(g.game_id||'');if(!id||ids.has(id))throw Error('duplicate_or_missing_schedule_id');ids.add(id);
   const w=week(Number(g.week));w.scheduled++;
   const scorePresent=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));
   const scored=scorePresent(g.home_score)&&scorePresent(g.away_score);if(scored)w.scored++;
   const e=frozen[id],p=e?.pick,ref=e?.evidenceArchive;
   let archivePick=null;
   const row={gameId:id,week:Number(g.week),kickoff:g.kickoff_iso||g.kickoff||null,scored,statRows:statCounts.get(id)||0,frozenEntry:Boolean(e),frozenAt:e?.frozenAt||null,candidates:0,rushAttemptCandidates:0,archiveStatus:'no_reference',holds:[]};
   if(e)w.frozenEntries++;
   if(p){w.withPick++;const cs=Array.isArray(p.candidateProps)&&p.candidateProps.length?p.candidateProps:[p];row.candidates=cs.length;row.rushAttemptCandidates=cs.filter(c=>c?.prop==='rush_attempts').length;w.candidates+=row.candidates;w.rushAttemptCandidates+=row.rushAttemptCandidates;}
   if(ref){
    w.archiveRefs++;
    try{
     if(!verifiedRef(ref,'gridiron-edge/pregame-evidence/'+encodeURIComponent(id)+'/'+ref.sha256+'.json.gz')||String(ref.gameId)!==id)throw Error('invalid_reference');
     const b=await checkRef(ref),a=parse(zlib.gunzipSync(b,{maxOutputLength:128*1024*1024}));
     archivePick=a.decision?.pick??null;
     if(id==='2026_15_CHI_BUF'){
      const wanted=x=>/swift|monangai/i.test(JSON.stringify(x?.player??x?.full_name??x?.name??x?.player_name??x?.display_name??x?.gsis_id??''));
      const identity=a.inputs?.playerIdentity||{};
      const people=Object.entries(identity).filter(([k,v])=>/swift|monangai/i.test(JSON.stringify(v)));
      const playerIds=new Set(people.map(([k])=>k));
      playerIds.add('00-0036275');
      const relevant=x=>wanted(x)||playerIds.has(String(x?.gsis_id??x?.player?.gsis_id??x?.playerId??''));
      const study=a.decision?.targetStudy?.players||{};
      const compactStats=x=>({gameId:x.game_id??null,week:x.week??null,team:x.team??null,position:x.position??null,playerId:x.player_id??x.gsis_id??null,player:x.player_display_name??x.player_name??null,carries:x.carries??x.stats?.rush_attempts??null,rushingYards:x.rushing_yards??x.stats?.rushing_yards??null,receivingYards:x.receiving_yards??x.stats?.receiving_yards??null,receptions:x.receptions??x.stats?.receptions??null,targets:x.targets??x.stats?.targets??null,receivingLong:x.receiving_long??null});
      report.chiBufRb={archiveSha256:ref.sha256,identity:people,roster:(a.inputs?.targetWeekRoster||[]).filter(relevant),injuries:(a.inputs?.targetWeekInjuries||[]).filter(relevant),audits:(a.decision?.playerAudits||[]).filter(relevant),eligible:(a.decision?.eligiblePlayers||[]).filter(relevant),study:Object.fromEntries(Object.entries(study).filter(([k,v])=>playerIds.has(k)||wanted(v)).map(([k,v])=>[k,{position:v.position??null,recentGames:v.recentGames??null,tendencies:Object.fromEntries(Object.entries(v.tendencies||{}).filter(([p])=>['rush_attempts','rushing_yards','receiving_yards','receptions','longest_reception'].includes(p)))}])),actualRows:stats.filter(x=>x.game_id===id&&(playerIds.has(String(x.player_id??x.gsis_id))||/swift|monangai/i.test(String(x.player_display_name??x.player_name??'')))).map(compactStats),status:'archived_evidence_and_latest_stats_not_independently_verified'};
     }
     const sr=ref.sourceArchive;
     if(!verifiedRef(sr,'gridiron-edge/pregame-source/'+sr?.sha256+'.tar.gz'))throw Error('invalid_source_reference');
     if(!sourceCache.has(sr.pathname)){try{await checkRef(sr);sourceCache.set(sr.pathname,{status:'verified',bytes:sr.bytes});}catch{sourceCache.set(sr.pathname,{status:'unavailable_or_mismatch',bytes:sr.bytes});}}
     const cached=sourceCache.get(sr.pathname);if(cached.status!=='verified'||cached.bytes!==sr.bytes)throw Error('source_archive_unverified');
     const mh=sha(Buffer.from(JSON.stringify(a.sourceManifest)));
     if(mh!==ref.sourceManifestSha256||mh!==sr.sourceManifestSha256||a.sourceArchive?.sha256!==sr.sha256)throw Error('manifest_link_mismatch');
     if(String(a.game?.game_id)!==id)throw Error('game_identity_mismatch');
     row.archiveStatus='byte_and_manifest_verified';
     const kickoff=timestamp(a.targetKickoffIso);
     const times=Object.values(a.sourceManifest?.sources||{}).map(s=>timestamp(s.fetchedAt));
     row.sourceTimes=Object.fromEntries(Object.entries(a.sourceManifest?.sources||{}).map(([k,v])=>[k,v.fetchedAt??null]));
     const required=['stats_player','pbp','snap_counts','schedules','weekly_rosters','depth_charts','injuries','ftn_charting','players'];
     if(Number.isFinite(kickoff)&&timestamp(e.frozenAt)<kickoff&&timestamp(a.capturedAt)<kickoff&&timestamp(a.pregameCutoff?.targetKickoffIso)===kickoff&&String(a.pregameCutoff?.targetGameId)===id&&a.pregameCutoff?.sourceAsOfKickoff===true&&a.sourceManifest?.ok===true&&Number(a.sourceManifest.season)===2026&&required.every(k=>Object.hasOwn(a.sourceManifest.sources||{},k))&&times.length&&times.every(t=>Number.isFinite(t)&&t<kickoff)){
      row.archiveStatus='byte_verified_pregame_timestamps';w.byteVerifiedPregameArchives++;
      row.archiveKickoff=a.targetKickoffIso;row.archiveCapturedAt=a.capturedAt;
      if(id==='2026_15_CIN_CAR'){
       try{
        const sourceFile=path.join(dir,'cin-car-pregame.tar.gz');
        fs.writeFileSync(sourceFile,await checkRef(sr));
        const priorSchedule=extractJson(sourceFile,'data/schedules.json');
        const priorStats=extractJson(sourceFile,'data/stats_player.json');
        const eligible=new Set(a.pregameCutoff.eligibleGameIds||[]);
        const teams=['CIN','CAR'];
        const isBack=x=>['RB','HB','FB'].includes(String(x?.position??x?.player?.position??'').toUpperCase());
        const roster=(a.inputs?.targetWeekRoster||[]).filter(x=>teams.includes(x.team)&&isBack(x));
        const ids=new Set(roster.map(x=>String(x.gsis_id)));
        const relevant=x=>ids.has(String(x?.gsis_id??x?.player?.gsis_id??x?.playerId??''));
        const statFields=['carries','rushing_yards','receptions','receiving_yards','targets'];
        const num=x=>x===null||x===undefined||String(x).trim()===''?null:Number.isFinite(Number(x))?Number(x):null;
        const compact=r=>({playerId:r.player_id??r.gsis_id??null,player:r.player_display_name??r.player_name??null,position:r.position??null,team:r.team??null,...Object.fromEntries(statFields.map(k=>[k,num(r[k])]))});
        const summarize=(g,team)=>{
         const rows=priorStats.filter(r=>String(r.game_id)===String(g.game_id)&&r.team===team&&Number(r.season)===2026&&isBack(r)).map(compact);
         return {gameId:g.game_id,week:Number(g.week),team,rows,totals:Object.fromEntries(statFields.map(k=>[k,rows.length&&rows.every(r=>r[k]!==null)?rows.reduce((n,r)=>n+r[k],0):null]))};
        };
        const windows=Object.fromEntries(teams.map(team=>{
         const games=priorSchedule.filter(g=>Number(g.season)===2026&&String(g.season_type||g.game_type)==='REG'&&eligible.has(g.game_id)&&(g.home_team===team||g.away_team===team)&&Number(g.week)<15).sort((x,y)=>Number(y.week)-Number(x.week)).slice(0,5).reverse();
         return [team,{teamBackfield:games.map(g=>summarize(g,team)),opposingBackfields:games.map(g=>summarize(g,g.home_team===team?g.away_team:g.home_team))}];
        }));
        const study=Object.fromEntries(Object.entries(a.decision?.targetStudy?.players||{}).filter(([k,v])=>ids.has(k)||relevant(v)).map(([k,v])=>[k,{position:v.position??null,recentGames:v.recentGames??null,tendencies:Object.fromEntries(Object.entries(v.tendencies||{}).filter(([p])=>['rush_attempts','rushing_yards','receiving_yards','receptions','longest_reception','longest_rush','rush_rec_yards'].includes(p)))}]));
        report.cinCarRb={status:teams.every(t=>windows[t].teamBackfield.length===5)?'archived_source_only':'incomplete_window',archiveSha256:ref.sha256,sourceArchiveSha256:sr.sha256,sourceFetchedAt:a.sourceManifest.sources.stats_player?.fetchedAt??null,roster,injuries:(a.inputs?.targetWeekInjuries||[]).filter(relevant),audits:(a.decision?.playerAudits||[]).filter(relevant),eligible:(a.decision?.eligiblePlayers||[]).filter(relevant),study,windows,actualRows:stats.filter(r=>r.game_id===id&&teams.includes(r.team)&&isBack(r)).map(compact),warnings:['RB/HB/FB combined; independent classification, participation, historical final timestamps and outcomes not verified','No missing stat converted to zero. Longest reception actual requires independent box score or play-by-play.']};
       }catch{report.cinCarRb={status:'held_archive_extraction_error'};}
      }
      if(Number(g.week)===15&&id!=='2026_15_CIN_CAR'&&id!=='2026_15_CHI_BUF'){
       try{
        const sourceFile=path.join(dir,'batch-pregame.tar.gz');
        fs.writeFileSync(sourceFile,await checkRef(sr));
        const priorSchedule=extractJson(sourceFile,'data/schedules.json');
        const priorStats=extractJson(sourceFile,'data/stats_player.json');
        const eligible=new Set(a.pregameCutoff.eligibleGameIds||[]);
        const teams=[g.away_team,g.home_team];
        const isBack=x=>['RB','HB','FB'].includes(String(x?.position??x?.player?.position??'').toUpperCase());
        const roster=(a.inputs?.targetWeekRoster||[]).filter(x=>teams.includes(x.team)&&isBack(x));
        const ids=new Set(roster.map(x=>String(x.gsis_id)));
        const relevant=x=>ids.has(String(x?.gsis_id??x?.player?.gsis_id??x?.playerId??''));
        const statFields=['carries','rushing_yards','receptions','receiving_yards','targets'];
        const num=x=>x===null||x===undefined||String(x).trim()===''?null:Number.isFinite(Number(x))?Number(x):null;
        const compact=r=>({playerId:r.player_id??r.gsis_id??null,player:r.player_display_name??r.player_name??null,position:r.position??null,team:r.team??null,...Object.fromEntries(statFields.map(k=>[k,num(r[k])]))});
        const summarize=(g,team)=>{
         const rows=priorStats.filter(r=>String(r.game_id)===String(g.game_id)&&r.team===team&&Number(r.season)===2026&&isBack(r)).map(compact);
         return {gameId:g.game_id,week:Number(g.week),team,rows,totals:Object.fromEntries(statFields.map(k=>[k,rows.length&&rows.every(r=>r[k]!==null)?rows.reduce((n,r)=>n+r[k],0):null]))};
        };
        const windows=Object.fromEntries(teams.map(team=>{
         const games=priorSchedule.filter(g=>Number(g.season)===2026&&String(g.season_type||g.game_type)==='REG'&&eligible.has(g.game_id)&&(g.home_team===team||g.away_team===team)&&Number(g.week)<15).sort((x,y)=>Number(y.week)-Number(x.week)).slice(0,5).reverse();
         return [team,{teamBackfield:games.map(g=>summarize(g,team)),opposingBackfields:games.map(g=>summarize(g,g.home_team===team?g.away_team:g.home_team))}];
        }));
        const study=Object.fromEntries(Object.entries(a.decision?.targetStudy?.players||{}).filter(([k,v])=>ids.has(k)||relevant(v)).map(([k,v])=>[k,{position:v.position??null,recentGames:v.recentGames??null,tendencies:Object.fromEntries(Object.entries(v.tendencies||{}).filter(([p])=>['rush_attempts','rushing_yards','receiving_yards','receptions','longest_reception','longest_rush','rush_rec_yards'].includes(p)))}]));
        (report.remainingRb??={})[id]={status:teams.every(t=>windows[t].teamBackfield.length===5)?'archived_source_only':'incomplete_window',archiveSha256:ref.sha256,sourceArchiveSha256:sr.sha256,sourceFetchedAt:a.sourceManifest.sources.stats_player?.fetchedAt??null,roster,injuries:(a.inputs?.targetWeekInjuries||[]).filter(relevant),audits:(a.decision?.playerAudits||[]).filter(relevant),eligible:(a.decision?.eligiblePlayers||[]).filter(relevant),study,windows,actualRows:stats.filter(r=>r.game_id===id&&teams.includes(r.team)&&isBack(r)).map(compact),warnings:['RB/HB/FB combined; independent classification, participation, historical final timestamps and outcomes not verified','No missing stat converted to zero. Longest reception actual requires independent box score or play-by-play.']};
       }catch{(report.remainingRb??={})[id]={status:'held_archive_extraction_error'};}
      }
      if(id==='2026_15_CHI_BUF'){
       try{
        const sourceFile=path.join(dir,'chi-buf-pregame.tar.gz');
        fs.writeFileSync(sourceFile,await checkRef(sr));
        const priorSchedule=extractJson(sourceFile,'data/schedules.json');
        const priorStats=extractJson(sourceFile,'data/stats_player.json');
        const eligible=new Set(a.pregameCutoff.eligibleGameIds||[]);
        const bufGames=priorSchedule.filter(g=>Number(g.season)===2026&&String(g.season_type||g.game_type)==='REG'&&eligible.has(g.game_id)&&(g.home_team==='BUF'||g.away_team==='BUF')&&Number(g.week)<15).sort((x,y)=>Number(y.week)-Number(x.week)).slice(0,5).reverse();
        const num=x=>x===null||x===undefined||String(x).trim()===''?null:Number.isFinite(Number(x))?Number(x):null;
        const statFields=['carries','rushing_yards','receptions','receiving_yards','targets'];
        const totals=rows=>Object.fromEntries(statFields.map(k=>[k,rows.length&&rows.every(r=>r[k]!==null)?rows.reduce((n,r)=>n+r[k],0):null]));
        const summarize=(g,team)=>{
         const raw=priorStats.filter(r=>String(r.game_id)===String(g.game_id)&&r.team===team&&Number(r.season)===2026);
         const backs=raw.filter(r=>['RB','HB','FB'].includes(String(r.position).toUpperCase())).map(r=>({playerId:r.player_id??r.gsis_id??null,player:r.player_display_name??r.player_name??null,position:r.position,...Object.fromEntries(statFields.map(k=>[k,num(r[k])]))}));
         return {gameId:g.game_id,week:Number(g.week),team,home:g.home_team,away:g.away_team,rows:backs,totals:totals(backs),classification:'source RB/HB/FB combined; independent HB classification and participation not verified'};
        };
        const opponents=bufGames.map(g=>summarize(g,g.home_team==='BUF'?g.away_team:g.home_team));
        const chicagoGames=priorSchedule.filter(g=>Number(g.season)===2026&&String(g.season_type||g.game_type)==='REG'&&eligible.has(g.game_id)&&(g.home_team==='CHI'||g.away_team==='CHI')&&Number(g.week)<15).sort((x,y)=>Number(y.week)-Number(x.week)).slice(0,5).reverse();
        report.chiBufOpponent={status:bufGames.length===5&&chicagoGames.length===5?'archived_source_only':'incomplete_window',sourceArchiveSha256:sr.sha256,sourceFetchedAt:a.sourceManifest.sources.stats_player?.fetchedAt??null,buffaloOpponents:opponents,chicagoBackfield:chicagoGames.map(g=>summarize(g,'CHI')),warnings:['Five prior weeks selected from archived schedule and cutoff eligible IDs; exact historical final timestamps not independently verified.','Source position and stat rows do not establish complete HB denominator. No missing value converted to zero.']};
       }catch{report.chiBufOpponent={status:'held_archive_extraction_error'};}
      }
     }else row.holds.push('pregame_timing_or_manifest_incomplete');
    }catch(err){row.archiveStatus='held';row.holds.push('archive_verification_failed');}
   }
   row.holds.push('independent_player_participation_and_line_audit_not_performed');
   if(Number(g.week)===15&&p){
    const original=list(p),archived=list(archivePick);
    const matched=row.archiveStatus==='byte_verified_pregame_timestamps'&&original.length===archived.length&&original.every((c,i)=>candidateKey(c)===candidateKey(archived[i]));
    row.candidateArchiveMatch=matched;row.archiveCandidateCount=archived.length;
    for(const [i,c] of original.entries()){
     const f=fields(c);const k=JSON.stringify([f.prop,f.market]);marketCounts[k]=(marketCounts[k]||0)+1;
     selections.push({gameId:id,week:15,frozenAt:row.frozenAt,kickoff:row.archiveKickoff??row.kickoff,archiveCapturedAt:row.archiveCapturedAt??null,archiveSha256:ref?.sha256??null,archiveStatus:row.archiveStatus,archiveSelectionMatch:matched,originalIndex:i,...f,originalCandidate:c,thresholdStatus:'unverified_market_origin',gradingStatus:'not_graded'});
    }
   }
   report.games.push(row);
  }
  report.unmatchedFrozenIds=Object.keys(frozen).filter(id=>!ids.has(id));
  report.uniqueSourceArchivesChecked=sourceCache.size;
  report.warnings.push('Scored is not a verified final timestamp. Byte verification is not independent source authentication. No prediction or market line promoted to fully verified.');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(()=>{report.status='incomplete_inventory_error';process.exitCode=1;}).finally(()=>{
 fs.mkdirSync('research-output',{recursive:true});
 fs.writeFileSync('research-output/rb01-archive-inventory.json',JSON.stringify(report,null,2)+'\n');
 fs.writeFileSync('research-output/rb01-week15-selections.json',JSON.stringify({schemaVersion:1,generatedAt:report.generatedAt,stateObject:report.objects['gridiron-edge/state/automation-state.json']??null,status:report.status,marketCounts,selections},null,2)+'\n');
 console.log('RB01_WEEK15_SELECTION_SUMMARY '+JSON.stringify({count:selections.length,matched:selections.filter(s=>s.archiveSelectionMatch).length,marketCounts}));
 for(const s of selections){const {originalCandidate,...summary}=s;console.log('RB01_WEEK15_SELECTION '+JSON.stringify(summary));}
 if(report.chiBufRb)console.log('RB01_CHI_BUF_RB '+JSON.stringify(report.chiBufRb));
 if(report.chiBufOpponent)console.log('RB01_CHI_BUF_OPPONENT '+JSON.stringify(report.chiBufOpponent));
 if(report.cinCarRb)console.log('RB01_CIN_CAR_RB '+JSON.stringify(report.cinCarRb));
 for(const [id,data] of Object.entries(report.remainingRb||{}))console.log('RB01_BATCH_RB '+JSON.stringify({gameId:id,...data}));
 console.log('RB01_INVENTORY_SUMMARY '+JSON.stringify({status:report.status,weeks:report.weeks,objects:report.objects,unmatchedFrozenCount:report.unmatchedFrozenIds.length,warnings:report.warnings}));
 if(report.status!=='inventory_only')process.exitCode=1;
});
