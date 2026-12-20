'use strict';
// Research-only: examine sealed v2 candidates; never change a ranking or imply medical severity.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const norm=x=>String(x??'').trim().toLowerCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
const known=x=>x!=null&&String(x).trim()!==''&&Number.isFinite(Number(x));
const num=x=>known(x)?Number(x):null;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const median=xs=>{const a=xs.slice().sort((x,y)=>x-y);return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.ceil((a.length-1)/2)])/2:null};
function timestamp(x){
  // No implicit UTC conversion for a local or date-only medical source timestamp.
  if(!x||!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(String(x)))return null;
  const t=Date.parse(x);return Number.isFinite(t)?t:null;
}
function practice(x){
  const t=norm(x);
  if(['full','fp','full participation','full participation in practice','full practice'].includes(t))return 'full';
  if(['limited','lp','limited participation','limited participation in practice','limited practice'].includes(t))return 'limited';
  if(['dnp','did not participate','did not participate in practice','did not practice','no practice'].includes(t))return 'did_not_practice';
  return 'unknown';
}
function bodyArea(x){
  const t=norm(x);
  if(!t)return 'unknown';
  if(/non injury|not injury|rest|personal|illness/.test(t))return 'non_injury_or_unspecified_illness';
  for(const [k,r] of Object.entries({knee:/\bknee\b/,ankle_foot:/ankle|foot|toe|achilles/,hamstring:/hamstring/,other_lower_body:/quad|calf|groin|hip|thigh|leg/,shoulder_arm:/shoulder|elbow|arm|biceps|triceps/,hand_finger:/hand|finger|thumb|wrist/,head_neck:/concussion|head|neck/,torso_back:/back|rib|chest|abdomen|oblique|core/}))if(r.test(t))return k;
  return 'other_reported';
}
function reportStatus(x){
 const t=norm(x);if(['out','inactive','ir','injured reserve','pup','suspended'].includes(t))return 'out';
 if(t==='doubtful'||t==='questionable')return t;
 if(!t)return 'no_game_designation';
 if(['available','active','probable'].includes(t))return 'available';
 return 'unrecognized';
}
function normalizedRow(row){
 const injuryText=[row.report_primary_injury,row.report_secondary_injury,row.practice_primary_injury,row.practice_secondary_injury,row.injury,row.injury_type].filter(x=>typeof x==='string'&&x.trim());
 const areas=[...new Set(injuryText.map(bodyArea))];
 return {practice:practice(row.practice_status),report:reportStatus(row.report_status),bodyArea:areas.length===1?areas[0]:areas.length>1?'multiple_reported':'unknown',
   injuryText:[...new Set(injuryText)],practiceDate:/^\d{4}-\d{2}-\d{2}$/.test(String(row.practice_date||''))?String(row.practice_date):null,
   rawTimestamp:row.date_modified??row.report_timestamp??row.published_at??null,practiceStatusRaw:row.practice_status??null,reportStatusRaw:row.report_status??null};
}
function evidence(rows,kickoff,mode){
 const k=timestamp(kickoff);if(k==null)throw Error('Invalid game kickoff');
 const usable=[],unknown=[],rejected=[];
 for(const source of rows){
  const r=normalizedRow(source),t=timestamp(r.rawTimestamp);
  if(r.rawTimestamp!=null&&String(r.rawTimestamp).trim()!==''&&t==null){rejected.push('invalid_time');continue;}
  if(t!=null&&t>=k){rejected.push('at_or_after_kickoff');continue;}
  if(t==null)unknown.push(r);else usable.push({...r,time:t});
 }
 // Exact timestamped subset, or clearly labelled week-only records. Never blend conflicting timing classes.
 let selected=usable.slice().sort((a,b)=>a.time-b.time),timing='timestamped_before_kickoff';
 if(!selected.length){
  if(mode==='weekly'&&unknown.length){selected=unknown;timing='weekly_time_unverified';}
  else return {timing:unknown.length?'undated_held':rejected.length?'invalid_or_postkickoff_held':'missing',practice:'unknown',bodyArea:'unknown',report:'unknown',progression:'unknown',observations:0,rejected:rejected.length};
 }
 const latest=timing==='timestamped_before_kickoff'?selected.filter(r=>r.time===selected.at(-1).time):selected;
 const sig=r=>JSON.stringify([r.practice,r.report,r.bodyArea,[...r.injuryText].sort()]);
 if(new Set(latest.map(sig)).size!==1)return {timing:'conflicting',practice:'unknown',report:'unknown',bodyArea:'unknown',progression:'unknown',observations:selected.length,rejected:rejected.length};
 const final=latest[0];let progression='unknown';
 // Date modified is not necessarily a practice date. Require actual per-day identifiers.
 if(timing==='timestamped_before_kickoff'){
  const byDay=new Map();
  for(const r of selected)if(r.practiceDate&&r.practice!=='unknown'&&Date.parse(r.practiceDate+'T00:00:00Z')<=r.time){
    const previous=byDay.get(r.practiceDate);
    if(previous&&previous.time===r.time&&previous.practice!==r.practice)byDay.set(r.practiceDate,{...r,practice:'unknown'});else if(!previous||r.time>previous.time)byDay.set(r.practiceDate,r);
  }
  const days=[...byDay.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,r])=>r);
  const rank={did_not_practice:0,limited:1,full:2};
  if(days.length>=2&&days.every(r=>r.practice in rank)){
    const d=rank[days.at(-1).practice]-rank[days[0].practice];
    progression=d>0?'improved':d<0?'worsened':'same_endpoints';
  }
 }
 return {...final,timing,progression,observations:selected.length,rejected:rejected.length};
}
function indexInjuries(rows){
 const map=new Map();
 for(const r of rows)if(Number(r.season)===2026&&r.gsis_id&&r.team&&Number.isInteger(Number(r.week))){
  const key=[String(r.gsis_id),String(r.team),Number(r.week)].join('|');if(!map.has(key))map.set(key,[]);map.get(key).push(r);
 }
 return map;
}
function readArtifact(root){
 const report=JSON.parse(fs.readFileSync(path.join(root,'report.json'),'utf8'));if(report.modelVersion!=='5d9b02431c3865d96b0f2ea111f8452502c0c5dc')throw Error('Unexpected replay source commit');
 const games=[];
 for(const m of report.manifest){
  const l=fs.readFileSync(path.join(root,'pregame',m.pregameFile)),g=fs.readFileSync(path.join(root,'grades',m.pregameFile));
  if(hash(l)!==m.pregameSha256||hash(g)!==m.gradeSha256)throw Error('Ledger digest mismatch '+m.gameId);
  const ledger=JSON.parse(l),grades=JSON.parse(g);if(grades.pregameDigest!==m.pregameSha256||String(ledger.gameId)!==String(m.gameId))throw Error('Mismatched ledger');
  const byKey=new Map(grades.grades.map(r=>[r.key,r]));if(byKey.size!==ledger.rows.length||ledger.rows.some(r=>!byKey.has(r.key)))throw Error('Grade mismatch '+m.gameId);
  games.push({ledger,grades:byKey});
 }
 return games;
}
function priorReport(index,player,team,game,schedule,mode){
 const prev=schedule.filter(g=>Number(g.week)<Number(game.week)&&[g.home_team,g.away_team].includes(team)&&g.home_score!=null&&g.home_score!==''&&g.away_score!=null&&g.away_score!==''&&timestamp(g.kickoff_iso)!=null&&timestamp(g.kickoff_iso)<timestamp(game.kickoff))
  .sort((a,b)=>timestamp(b.kickoff_iso)-timestamp(a.kickoff_iso));
 let outCount=0;const records=[];
 for(const g of prev.slice(0,5)){
  const e=evidence(index.get([player,team,Number(g.week)].join('|'))||[],g.kickoff_iso,mode);
  records.push({week:Number(g.week),gameId:g.game_id,timing:e.timing,report:e.report});
  if(e.report==='out')outCount++;else break;
 }
 const last=records[0];return {priorOutReport:last?.report==='out'?'prior_out_report':last&&['available','no_game_designation','questionable','doubtful'].includes(last.report)?'prior_other_report':'unknown',
  consecutiveOutReports:outCount?String(outCount):last&&last.report!=='unknown'?'0':'unknown',records};
}
function rbCarryContext(player,team,ledger,statsByGame){
 const ids=ledger.cutoff?.eligibleGameIds||[];
 const games=ids.map(id=>({id,rows:(statsByGame[id]||[]).filter(r=>r.team===team&&['RB','FB'].includes(r.position))}));
 const shares=[];
 for(const {id,rows} of games){
  if(rows.length<2||new Set(rows.map(r=>r.gsis_id)).size!==rows.length||rows.some(r=>!r.gsis_id||num(r.stats?.rush_attempts)==null))continue;
  const row=rows.find(r=>String(r.gsis_id)===player),total=rows.reduce((n,r)=>n+num(r.stats.rush_attempts),0);
  if(!row||total<=0)continue;
  shares.push({gameId:id,share:num(row.stats.rush_attempts)/total,carries:num(row.stats.rush_attempts),recordedBackfieldCarries:total,otherBackfieldCarries:total-num(row.stats.rush_attempts)});
 }
 // Game IDs use season/week/team convention. Sort parsed week, not candidate outcome.
 shares.sort((a,b)=>Number(a.gameId.split('_')[1])-Number(b.gameId.split('_')[1])||a.gameId.localeCompare(b.gameId));
 const last5=shares.slice(-5);
 const recent=last5.at(-1),prior=last5.slice(0,-1);
 const center=median(prior.map(r=>r.share));const change=recent&&prior.length>=3?recent.share-center:null;
 return {observations:last5,change,category:change==null?'unknown':change>=0.15?'share_up_15pp':change<=-0.15?'share_down_15pp':'within_15pp'};
}
function count(t,r){
 t.candidates++;t.playerGames.add(r.playerGame);t.games.add(r.gameId);
 const g=r.grade.status,k=({hit:'hits',miss:'misses',push:'pushes',missing_actual:'missingActual'})[g];if(!k)throw Error('Unknown sealed grade '+g);t[k]++;
 if(num(r.grade.actual)!=null){const a=Number(r.grade.actual),line=r.line;t.actualUnder+=Number(a<line);t.actualOver+=Number(a>line);t.actualEqual+=Number(a===line);}
 if(r.realizedOpportunity!=null&&r.opportunityMedian!=null){t.workloadN++;t.workloadIncrease+=Number(r.realizedOpportunity>r.opportunityMedian);t.workloadDeltaSum+=r.realizedOpportunity-r.opportunityMedian;}
}
const blank=()=>({candidates:0,playerGames:new Set(),games:new Set(),hits:0,misses:0,pushes:0,missingActual:0,actualUnder:0,actualOver:0,actualEqual:0,workloadN:0,workloadIncrease:0,workloadDeltaSum:0});
function summarize(rows){
 const features=['practice','bodyArea','progression','priorOutReport','consecutiveOutReports','rbCarryShareChange'];
 const by={};
 for(const r of rows)for(const f of features){
  // Each feature in isolation, stratified by position, market, side. No arbitrary weights.
  const k=[f,r[f],r.position,r.prop,r.side].join('|');count(by[k]||=blank(),r);
 }
 return Object.fromEntries(Object.entries(by).map(([k,t])=>[k,{...t,playerGames:t.playerGames.size,games:t.games.size,
   hitRate:t.hits+t.misses?t.hits/(t.hits+t.misses):null,underRate:t.actualUnder+t.actualOver?t.actualUnder/(t.actualUnder+t.actualOver):null,
   avgWorkloadDelta:t.workloadN?t.workloadDeltaSum/t.workloadN:null}]));
}
function featureCoverage(rows){
 const playerGames=new Map();for(const r of rows)playerGames.set(r.playerGame,r);
 const out={candidates:rows.length,playerGames:playerGames.size,features:{}};
 for(const f of ['timing','practice','bodyArea','progression','priorOutReport','consecutiveOutReports','rbCarryShareChange']){
  const c={};for(const r of playerGames.values())c[r[f]]=(c[r[f]]||0)+1;out.features[f]=c;
 }
 return out;
}
function run(){
 const N=require('./normalize'), V=require('./comparative-prop-v2');
 const raw=name=>JSON.parse(fs.readFileSync(path.join('data',name+'.json'),'utf8'));
 const injuries=raw('injuries'),manifest=raw('manifest'),schedule=N.normalizeSchedules(raw('schedules')).filter(g=>String(g.season_type||g.game_type||'REG').toUpperCase()==='REG');
 if(Number(manifest.season)!==2026||manifest.ok!==true)throw Error('Unvalidated source manifest');
 const index=indexInjuries(injuries),statsByGame={},snapsByGame={};
 for(const r of N.normalizeStats(raw('stats_player')))if(String(r.season_type||'REG').toUpperCase()==='REG'&&r.game_id)(statsByGame[r.game_id]||=[]).push(r);
 for(const r of N.normalizeSnaps(raw('snap_counts'),raw('players')))if(r.game_id)(snapsByGame[r.game_id]||=[]).push(r);
 const games=readArtifact(process.argv[2]||'v2-input');
 const modes={strict:[],weekly:[]};const cache=new Map();
 for(const {ledger,grades} of games)for(const r of ledger.rows){
  const player=String(r.playerId),currentKey=[player,r.team,Number(ledger.week)].join('|'),playerGame=ledger.gameId+'|'+player;
  const targetRows=(statsByGame[ledger.gameId]||[]).filter(x=>String(x.gsis_id)===player&&x.team===r.team);
  const grade=grades.get(r.key),opportunities=r.features?.workload?.values||[];
  const opportunityMedian=opportunities.length>=4&&opportunities.every(v=>num(v)!=null)?median(opportunities.map(Number)):null;
  const actualRow=targetRows.length===1?targetRows[0]:null;
  // Confirm the refreshed row agrees with the sealed actual. Longest markets
  // require PBP reconciliation, not available in this workload-only diagnostic.
  const matchedActual=actualRow&&!r.prop.startsWith('longest')?V.verifiedActual(({statRow,prop})=>statRow.stats?.[prop],{prop:r.prop,statRow:actualRow}):null;
  const realizedOpportunity=matchedActual!=null&&num(grade.actual)!=null&&matchedActual===Number(grade.actual)
    ?V.opportunityFor({snapsByGame},r.prop,actualRow.stats,{gameId:ledger.gameId,playerId:player,position:r.position}):null;
  for(const mode of Object.keys(modes)){
   const ck=mode+'|'+playerGame;
   if(!cache.has(ck)){
    const e=evidence(index.get(currentKey)||[],ledger.kickoff,mode),prior=priorReport(index,player,r.team,ledger,schedule,mode);
    const backfield=['RB','FB'].includes(r.position)?rbCarryContext(player,r.team,ledger,statsByGame):{category:'not_applicable',observations:[],change:null};
    cache.set(ck,{e,prior,backfield});
   }
   const {e,prior,backfield}=cache.get(ck);
   modes[mode].push({gameId:ledger.gameId,week:ledger.week,playerGame,playerId:player,player:r.player,team:r.team,position:r.position,prop:r.prop,line:r.referenceThreshold,side:r.recommendedSide,grade,
    timing:e.timing,practice:e.practice,bodyArea:e.bodyArea,progression:e.progression,report:e.report,priorOutReport:prior.priorOutReport,consecutiveOutReports:prior.consecutiveOutReports,rbCarryShareChange:backfield.category,
    injuryEvidence:e,priorReports:prior.records,backfield,opportunityMedian,realizedOpportunity});
  }
 }
 const cohorts={all:r=>true,weeks1to10:r=>r.week<=10,weeks11to14:r=>r.week>=11&&r.week<=14,week15Development:r=>r.week===15};
 const report={schemaVersion:1,status:'retrospective_observational_not_causal_or_calibrated',modelCommit:process.env.GITHUB_SHA||null,sourceManifest:manifest.sources?.injuries,sourceManifestFinishedAt:manifest.finishedAt,
  restoredSourceSchema:{rows:injuries.length,keys:[...new Set(injuries.flatMap(Object.keys))].sort(),withExplicitTimestamp:injuries.filter(r=>timestamp(normalizedRow(r).rawTimestamp)!=null).length,withPracticeDate:injuries.filter(r=>normalizedRow(r).practiceDate!=null).length},
  sealedGames:games.length,cohorts:Object.fromEntries(Object.entries(cohorts).map(([k,filter])=>[k,Object.fromEntries(Object.entries(modes).map(([m,rs])=>[m,{coverage:featureCoverage(rs.filter(filter)),strata:summarize(rs.filter(filter))}]))])),
  limitations:['Weekly undated reports are exploratory, not timestamp-verified. No missing record establishes healthy status. Report labels are not clinical injury grades. No daily practice history inferred without distinct dated reports.','Prior out report is not independent confirmation of missed game. Backfield share reflects known RB/FB box-score rows only, not depth chart roles.','All outcomes are sealed v2 research-reference lines, not historical sportsbook prices. Correlated markets and shared games are not independent observations.','Original candidate eligibility itself selects availability-confirmed players; out/questionable groups cannot be evaluated as prediction candidates. No model weights altered.','Raw restored snapshot version may differ from v2 source; target postgame opportunity diagnostics are separate from sealed outcomes. No Saturday grades or prospective holdout claimed.']};
 fs.mkdirSync('injury-context-output');
 fs.writeFileSync('injury-context-output/report.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 for(const [k,rows] of Object.entries(modes))fs.writeFileSync('injury-context-output/'+k+'-observations.json',JSON.stringify(rows,null,2)+'\n',{flag:'wx'});
 console.log('INJURY_SCHEMA '+JSON.stringify(report.restoredSourceSchema));
 for(const [k,cohort] of Object.entries(report.cohorts))for(const [mode,s] of Object.entries(cohort))console.log('INJURY_COVERAGE '+JSON.stringify({cohort:k,mode,...s.coverage}));
}
if(require.main===module)run();
module.exports={timestamp,practice,bodyArea,reportStatus,evidence,indexInjuries,priorReport,rbCarryContext,featureCoverage,summarize,readArtifact};
