'use strict';
// Research-only: distinguish source coverage from box-score reconciliation.
// No prediction or source-data changes.
const fs=require('node:fs');
const number=v=>v!=null&&String(v).trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
const name=v=>String(v||'').toLowerCase().replace(/[^a-z0-9 ]/g,'').replace(/\s+(jr|sr|ii|iii|iv)$/,'').replace(/\s+/g,'');
const names=r=>[r.player_display_name,r.player_name,r.full_name,r.name].filter(Boolean).map(name);
const reg=r=>Number(r.season)===2026&&String(r.season_type||r.game_type).toUpperCase()==='REG'&&Number(r.week)===15;
function metric(label,actual,expected){return {label,actual,expected,status:actual==null?'missing':actual===expected?'match':'mismatch'}}
function audit(reference,schedules,stats,pbp,snaps){
 return reference.map(ref=>{
  const games=schedules.filter(r=>reg(r)&&r.game_id===ref.gameId);
  const schedule=games.length===1?games[0]:null;
  const checks=[metric('awayScore',number(schedule?.away_score),ref.awayScore),metric('homeScore',number(schedule?.home_score),ref.homeScore)];
  const rows=stats.filter(r=>reg(r)&&r.game_id===ref.gameId);
  const teams=Object.fromEntries(Object.entries(ref.teams).map(([t,expected])=>{
   const rr=rows.filter(r=>r.team===t);
   const ids=rr.map(r=>r.player_id||r.gsis_id);
   const unique=rr.length>0&&ids.every(Boolean)&&new Set(ids).size===ids.length;
   const metrics=Object.entries(expected).map(([k,v])=>{
    const vals=rr.map(r=>number(r[k]));
    return metric(k,unique&&vals.every(x=>x!=null)?vals.reduce((a,b)=>a+b,0):null,v);
   });
   const leaders=Object.entries(ref.leaders[t]).flatMap(([market,players])=>players.map(p=>{
    const match=rr.filter(r=>r.position===p.position&&names(r).includes(name(p.name)));
    const {name:player,position,...values}=p;
    return {player,position,market,matchedRows:match.length,metrics:Object.entries(values).map(([k,v])=>metric(k,unique&&match.length===1?number(match[0][k]):null,v))};
   }));
   return [t,{rows:rr.length,uniquePlayerRows:unique,metrics,leaders}];
  }));
  const all=[...checks,...Object.values(teams).flatMap(t=>[...t.metrics,...t.leaders.flatMap(p=>p.metrics)])];
  const counts=Object.fromEntries(['match','missing','mismatch'].map(s=>[s,all.filter(m=>m.status===s).length]));
  const coverage={scheduleRows:games.length,playerStats:rows.length,pbp:pbp.filter(r=>r.game_id===ref.gameId).length,snaps:snaps.filter(r=>r.game_id===ref.gameId).length};
  return {gameId:ref.gameId,coverage,checks,teams,counts,status:counts.missing||counts.mismatch||!coverage.pbp||!coverage.snaps?'held':'reference_checks_pass'};
 });
}
if(require.main===module){
 const raw=n=>JSON.parse(fs.readFileSync('data/'+n+'.json','utf8'));
 const manifest=raw('manifest');
 if(manifest.season!==2026||manifest.ok!==true)throw Error('Source manifest invalid');
 const ref=JSON.parse(fs.readFileSync('research/saturday-2026-12-19-reference.json','utf8'));
 const games=audit(ref.games,raw('schedules'),raw('stats_player'),raw('pbp'),raw('snap_counts'));
 fs.mkdirSync('saturday-audit-output',{recursive:true});
 fs.writeFileSync('saturday-audit-output/report.json',JSON.stringify({schemaVersion:1,commit:process.env.GITHUB_SHA||null,manifest,games,reference:ref.provenance,limitations:['Name/position/team cross-check is not independent full identity proof. Leader categories are a limited sample, not full per-player reconciliation. Snap/PBP coverage is row presence, not statistical reconciliation. Zero requires explicit numeric source field. No source changes or prediction changes.']},null,2)+'\n',{flag:'wx'});
 for(const g of games)console.log('SATURDAY_AUDIT '+JSON.stringify({gameId:g.gameId,coverage:g.coverage,counts:g.counts,status:g.status}));
}
module.exports={audit,number};
