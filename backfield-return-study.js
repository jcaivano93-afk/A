'use strict';
// Observational research only. No confidence scores or production changes.
const fs=require('node:fs'), crypto=require('node:crypto');
const {normalizeStats,normalizeSnaps,normalizeSchedules}=require('./normalize');
const {evidence,indexInjuries,timestamp}=require('./injury-context-study');
const number=x=>x!=null&&String(x).trim()!==''&&Number.isFinite(Number(x))?Number(x):null;
const count=x=>{const n=number(x);return n!=null&&Number.isInteger(n)&&n>=0?n:null};
const med=a=>{const b=a.filter(x=>x!=null).sort((a,b)=>a-b);return b.length?(b[(b.length-1)>>1]+b[b.length>>1])/2:null};
const metricMap={carries:'rush_attempts',targets:'targets',receptions:'receptions',rushYards:'rushing_yards',recYards:'receiving_yards'};
const back=r=>['RB','FB'].includes(r.position);
const id=r=>String(r.gsis_id||'');
const key=(game,team)=>game+'|'+team;
function index(rows){
 const m=new Map();for(const r of rows)if(r.game_id&&r.team){const k=key(r.game_id,r.team);if(!m.has(k))m.set(k,[]);m.get(k).push(r)}return m;
}
function teamGame(game,team,stats,snaps){
 const rows=(stats||[]).filter(back),ss=(snaps||[]).filter(back);
 if(!rows.length)return {gameId:game.game_id,valid:false,reason:'missing_backfield_stats'};
 if(rows.some(r=>!id(r))||new Set(rows.map(id)).size!==rows.length)return {gameId:game.game_id,valid:false,reason:'ambiguous_stat_identity'};
 const snapMap=new Map();let snapConflict=false;
 for(const s of ss){if(!id(s)||snapMap.has(id(s))){snapConflict=true;continue}snapMap.set(id(s),s)}
 const players={};
 for(const r of rows){
  const s=snapMap.get(id(r));const p={id:id(r),name:r.player_display_name||r.player_name||r.full_name||r.name||id(r),position:r.position,offenseSnaps:s?count(s.offense_snaps):null};
  for(const [k,v] of Object.entries(metricMap))p[k]=['rushYards','recYards'].includes(k)?number(r.stats?.[v]):count(r.stats?.[v]);
  p.touches=p.carries!=null&&p.receptions!=null?p.carries+p.receptions:null;
  p.scrimmageYards=p.rushYards!=null&&p.recYards!=null?p.rushYards+p.recYards:null;
  p.participation=p.offenseSnaps>0||p.carries>0||p.targets>0||p.receptions>0?'observed_offense':p.offenseSnaps===0?'observed_zero_offense_snaps':'unknown';
  if(p.offenseSnaps===0&&(p.carries>0||p.targets>0||p.receptions>0))snapConflict=true;
  players[id(r)]=p;
 }
 // Retain unmatched snap players; do not impute their statistics as zero.
 for(const s of snapMap.values())if(!players[id(s)])players[id(s)]={id:id(s),name:s.player||s.player_name||id(s),position:s.position,offenseSnaps:count(s.offense_snaps),participation:count(s.offense_snaps)>0?'observed_offense':count(s.offense_snaps)===0?'observed_zero_offense_snaps':'unknown'};
 const off=Object.values(players).filter(p=>p.participation==='observed_offense');
 // Recorded denominator only: all stat rows must have explicit metrics; every
 // offensive-snap back must have a corresponding stat row for a reconciled share.
 const totals={};for(const k of [...Object.keys(metricMap),'touches','scrimmageYards']){
  const vals=rows.map(r=>players[id(r)][k]);totals[k]=vals.every(v=>v!=null)?vals.reduce((a,b)=>a+b,0):null;
 }
 const shareCoverage=ss.length>0&&!snapConflict&&off.every(p=>rows.some(r=>id(r)===p.id)&&p.offenseSnaps!=null)&&rows.every(r=>snapMap.has(id(r))&&players[id(r)].offenseSnaps!=null)?'snap_linked_recorded_backfield':'recorded_stat_rows_only';
 for(const p of Object.values(players))for(const k of ['carries','targets','touches'])p[k+'Share']=p[k]!=null&&totals[k]>0?p[k]/totals[k]:null;
 return {valid:true,gameId:game.game_id,week:game.week,kickoff:game.kickoff_iso,team,opponent:game.home_team===team?game.away_team:game.home_team,teamPoints:game.home_team===team?number(game.home_score):number(game.away_score),oppPoints:game.home_team===team?number(game.away_score):number(game.home_score),players,totals,shareCoverage,snapConflict,statRows:rows.length,snapRows:ss.length};
}
function injuryOut(e){return e.report==='out'&&['out','inactive','ir','injured reserve','pup'].includes(String(e.reportStatusRaw||'').trim().toLowerCase())&&!['unknown','non_injury_or_unspecified_illness'].includes(e.bodyArea)}
function report(index,p,team,g){return evidence(index.get(p+'|'+team+'|'+g.week)||[],g.kickoff,'weekly')}
function leader(g,exclude){
 if(!g.valid||g.totals.carries==null||g.totals.carries<=0)return null;
 const rows=Object.values(g.players).filter(p=>p.id!==exclude&&p.participation==='observed_offense'&&p.carries>0).sort((a,b)=>b.carries-a.carries||a.id.localeCompare(b.id));
 // Ties not arbitrarily treated as lead back.
 return rows.length&&(rows.length===1||rows[0].carries>rows[1].carries)?rows[0]:null;
}
const metrics=['carries','targets','receptions','touches','rushYards','recYards','scrimmageYards','offenseSnaps','carriesShare','targetsShare','touchesShare'];
function snapshot(p){if(!p)return null;return {id:p.id,name:p.name,position:p.position,participation:p.participation,...Object.fromEntries(metrics.map(k=>[k,p[k]??null]))}}
function baseline(history,player){
 // Last three actual offensive appearances in five immediately preceding TEAM games.
 const rows=history.slice(-5).filter(g=>g.valid&&g.players[player]?.participation==='observed_offense').slice(-3).map(g=>({gameId:g.gameId,week:g.week,shareCoverage:g.shareCoverage,...snapshot(g.players[player])}));
 const values={};for(const m of metrics){const a=rows.map(r=>r[m]).filter(x=>x!=null);values[m]=a.length>=2?med(a):null}
 return {n:rows.length,rows,values};
}
function diff(a,b){return Object.fromEntries(metrics.map(m=>[m,a?.[m]!=null&&b?.[m]!=null?a[m]-b[m]:null]))}
function study(teamGames,injuries){
 const events=[],controls=[],rejected={},coverage={teamGames:0,valid:0,snapLinked:0,missingStats:0};
 const bump=k=>rejected[k]=(rejected[k]||0)+1;
 for(const [team,seq] of Object.entries(teamGames)){
  const games=seq.slice().sort((a,b)=>timestamp(a.kickoff)-timestamp(b.kickoff));
  for(let i=0;i<games.length;i++){
   const g=games[i];coverage.teamGames++;if(g.valid){coverage.valid++;if(g.shareCoverage==='snap_linked_recorded_backfield')coverage.snapLinked++}else{coverage.missingStats++;bump(g.reason||'invalid_game')}
   if(i===0)continue;const prev=games[i-1];if(!g.valid||!prev.valid){bump('missing_adjacent_team_game');continue}
   const priorLead=leader(prev),returns=[];
   for(const p of Object.values(g.players)){
    if(p.position!=='RB'||p.participation!=='observed_offense')continue;
    const r=report(injuries,p.id,team,prev);
    if(!injuryOut(r))continue;
    if(prev.players[p.id]?.participation==='observed_offense'){bump('prior_out_but_offensive_participation');continue}
    const current=report(injuries,p.id,team,g);
    if(['out','doubtful'].includes(current.report)||current.timing==='conflicting'){bump('current_report_conflicts_or_unresolved');continue}
    // Actual return is known only retrospectively. Prior report is not independently
    // verified and missing prior box score row does not prove zero snaps.
    let absenceStart=i-1,absenceReports=[{gameId:prev.gameId,week:prev.week,...r}];
    while(absenceStart>0){
     const a=games[absenceStart-1];if(!a.valid||a.players[p.id]?.participation==='observed_offense')break;
     const e=report(injuries,p.id,team,a);if(!injuryOut(e))break;
     absenceReports.unshift({gameId:a.gameId,week:a.week,...e});absenceStart--;
    }
    const history=games.slice(0,absenceStart);
    const pre=baseline(history,p.id),replacement=priorLead&&priorLead.id!==p.id?priorLead:null;
    const replPre=replacement?baseline(history,replacement.id):null;
    const replReturn=replacement?snapshot(g.players[replacement.id]):null;
    const activeReplacement=replReturn?.participation==='observed_offense';
    const playerReturn=snapshot(p);
    const teammateRows=Object.values(prev.players).filter(t=>t.id!==p.id&&t.participation==='observed_offense').map(t=>{
     const b=baseline(history,t.id),tReturn=snapshot(g.players[t.id]);return {player:snapshot(t),preAbsence:b,target:tReturn,changeFromAbsence:diff(tReturn,snapshot(t)),changeFromBaseline:diff(tReturn,b.values)};
    });
    const observedAbsence=prev.players[p.id]?.participation==='observed_zero_offense_snaps'?'explicit_zero_offense_snap_row':'prior_out_report_no_observed_offense_conflict';
    returns.push({team,gameId:g.gameId,week:g.week,kickoff:g.kickoff,opponent:g.opponent,priorGame:prev.gameId,priorWeek:prev.week,priorOpponent:prev.opponent,returning:playerReturn,
     priorReport:r,currentReport:current,priorParticipation:observedAbsence,consecutiveOutReports:absenceReports.length,absenceReports,preAbsence:pre,
     returnVsBaseline:diff(playerReturn,pre.values),replacement:replacement?{absence:snapshot(replacement),preAbsence:replPre,target:replReturn,activeOnReturn:activeReplacement,changeFromAbsence:diff(replReturn,snapshot(replacement)),changeFromBaseline:diff(replReturn,replPre.values)}:null,
     teammates:teammateRows,teamAbsence:prev.totals,teamReturn:g.totals,teamPoints:{absence:prev.teamPoints,return:g.teamPoints},opponentPoints:{absence:prev.oppPoints,return:g.oppPoints},shareCoverage:{prior:prev.shareCoverage,target:g.shareCoverage}});
   }
   for(const e of returns){e.multipleReturns=returns.length>1;events.push(e)}
   // Descriptive comparison: previous-game carry leader plays again, and no
   // identified returning RB. Not a healthy or matched counterfactual.
   if(!returns.length&&priorLead&&g.players[priorLead.id]?.participation==='observed_offense'){
    const p=snapshot(priorLead),t=snapshot(g.players[priorLead.id]);
    controls.push({team,gameId:g.gameId,week:g.week,priorGame:prev.gameId,leader:p,target:t,delta:diff(t,p),teamAbsence:prev.totals,teamReturn:g.totals,shareCoverage:{prior:prev.shareCoverage,target:g.shareCoverage}});
   }
  }
 }
 return {events,controls,rejected,coverage};
}
function describe(xs){const a=xs.filter(x=>x!=null);return {n:a.length,median:med(a),mean:a.length?a.reduce((s,x)=>s+x,0)/a.length:null,down:a.filter(x=>x<0).length,same:a.filter(x=>x===0).length,up:a.filter(x=>x>0).length}}
function summarize(result){
 const {events,controls}=result;
 const summary=es=>({events:es.length,uniquePlayers:new Set(es.map(e=>e.returning.id)).size,teamGames:new Set(es.map(e=>e.team+'|'+e.gameId)).size,returnVsBaseline:Object.fromEntries(metrics.map(m=>[m,describe(es.map(e=>e.returnVsBaseline[m]))])),replacementChange:Object.fromEntries(metrics.map(m=>[m,describe(es.filter(e=>e.replacement?.activeOnReturn).map(e=>e.replacement.changeFromAbsence[m]))])),teamCarryChange:describe([...new Map(es.map(e=>[e.team+'|'+e.gameId,e])).values()].map(e=>e.teamReturn.carries!=null&&e.teamAbsence.carries!=null?e.teamReturn.carries-e.teamAbsence.carries:null)),priorParticipation:es.reduce((a,e)=>(a[e.priorParticipation]=(a[e.priorParticipation]||0)+1,a),{})});
 const periods={all:()=>true,weeks1to10:e=>e.week<=10,weeks11to14:e=>e.week>=11&&e.week<=14,week15:e=>e.week===15};
 return Object.fromEntries(Object.entries(periods).map(([k,f])=>{const es=events.filter(f),cs=controls.filter(f);return [k,{all:summary(es),singleReturn:summary(es.filter(e=>!e.multipleReturns)),snapLinked:summary(es.filter(e=>e.shareCoverage.prior==='snap_linked_recorded_backfield'&&e.shareCoverage.target==='snap_linked_recorded_backfield')),practice:Object.fromEntries(['full','limited','did_not_practice','unknown'].map(p=>[p,summary(es.filter(e=>e.currentReport.practice===p))])),comparison:{teamGames:cs.length,leaderCarryChange:describe(cs.map(e=>e.delta.carries)),leaderCarryShareChange:describe(cs.map(e=>e.delta.carriesShare))}}]}));
}
function run(){
 const raw=n=>JSON.parse(fs.readFileSync('data/'+n+'.json','utf8'));
 const manifest=raw('manifest');if(Number(manifest.season)!==2026||manifest.ok!==true)throw Error('Unvalidated source manifest');
 const schedule=normalizeSchedules(raw('schedules')).filter(g=>Number(g.season)===2026&&String(g.season_type||g.game_type).toUpperCase()==='REG'&&g.week<=15&&number(g.away_score)!=null&&number(g.home_score)!=null&&timestamp(g.kickoff_iso)!=null);
 const stats=index(normalizeStats(raw('stats_player')).filter(r=>String(r.season_type||'REG').toUpperCase()==='REG'));
 const snaps=index(normalizeSnaps(raw('snap_counts'),raw('players')));
 const teamGames={};
 for(const g of schedule)for(const team of [g.home_team,g.away_team]){
  const k=key(g.game_id,team),t=teamGame(g,team,stats.get(k),snaps.get(k));(teamGames[team]||=[]).push({...t,week:g.week,kickoff:g.kickoff_iso,team});
 }
 const injuryRows=raw('injuries'),result=study(teamGames,indexInjuries(injuryRows)),summary=summarize(result);
 const report={schemaVersion:1,codeCommit:process.env.GITHUB_SHA||null,sourceManifest:manifest,coverage:result.coverage,excluded:result.rejected,cohorts:summary,limitations:['Retrospective exploratory study, not a time-verified pregame prediction; source injury rows may be undated.','Prior out designation with no contradictory offense observation is not independent confirmation of an actual missed game. Current return established only by observed offense. Missing statistics are not zero.','Recorded backfield shares exclude QBs/WRs; snap-linked and less-complete shares remain separately identified. Player identity and outcomes are not independently verified.','Replacement and pre-absence baseline selected from prior games; actual return eligibility is retrospective. Questionable reports remain unresolved as pregame availability, even where postgame participation is observed. Baseline requires at least two recorded offensive appearances before the consecutive out span.','Prior-game carry leader comparison is descriptive and subject to mean reversion; not a healthy matched control. Different team-volume, opponent, injury and personnel effects can confound associations.','No sportsbook lines, probabilities, or ranking changes. Saturday included only if structured historical data actually exist.']};
 fs.mkdirSync('backfield-return-output');for(const [n,o] of Object.entries({report,events:result.events,controls:result.controls,'team-game-coverage':Object.values(teamGames).flat().map(({players,...g})=>g)}))fs.writeFileSync('backfield-return-output/'+n+'.json',JSON.stringify(o,null,2)+'\n',{flag:'wx'});
 console.log('BACKFIELD_COVERAGE '+JSON.stringify(result.coverage));
 for(const [k,s] of Object.entries(summary))console.log('BACKFIELD_SUMMARY '+JSON.stringify({cohort:k,n:s.all.events,returnVsBaseline:s.all.returnVsBaseline.carries,replacementChange:s.all.replacementChange.carries,comparison:s.comparison.leaderCarryChange}));
}
if(require.main===module)run();
module.exports={teamGame,study,baseline,leader,summarize,injuryOut};
