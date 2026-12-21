'use strict';
// Experimental descriptive features, not prediction weights.
const held=reason=>({status:'held',reason});
const id=v=>typeof v==='string'&&v.trim().length>0&&v.trim()===v;
const ts=v=>typeof v==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(v)?Date.parse(v):NaN;
const count=v=>Number.isSafeInteger(v)&&v>=0;
const distinctIds=v=>Array.isArray(v)&&v.every(id)&&new Set(v).size===v.length;
function opponentOpportunity(rows,options={}){
 const {defense,cutoff,expectedGameIds,currentFront}=options;
 const end=ts(cutoff);
 if(!id(defense)||!Number.isFinite(end)||!Array.isArray(rows)||!distinctIds(expectedGameIds)||expectedGameIds.length!==5)return held('invalid_schedule_window');
 const ids=new Set(expectedGameIds), selected=new Map(), starts=new Set();
 for(const row of rows){
  if(!row||typeof row!=='object')return held('invalid_row');
  if(!ids.has(row.gameId))continue;
  const start=ts(row.kickoff), final=ts(row.finalAt), observed=ts(row.observedAt);
  if(selected.has(row.gameId)||starts.has(start))return held('duplicate_or_ambiguous_game');
  if(row.defense!==defense||!id(row.offense)||row.offense===defense||row.verified!==true||![start,final,observed].every(Number.isFinite)||!(start<final&&final<=observed&&observed<end)||!count(row.halfbackAttempts)||!Number.isSafeInteger(row.halfbackRushYards)||(row.halfbackAttempts===0&&row.halfbackRushYards!==0))return held('unverified_game');
  selected.set(row.gameId,{row,start});starts.add(start);
 }
 if(selected.size!==5)return held('missing_scheduled_game');
 const ordered=[...selected.values()].sort((a,b)=>a.start-b.start);
 const perGame=ordered.map(({row:r})=>({gameId:r.gameId,offense:r.offense,attempts:r.halfbackAttempts,yards:r.halfbackRushYards,yardsPerCarry:r.halfbackAttempts?r.halfbackRushYards/r.halfbackAttempts:null}));
 const attempts=perGame.reduce((s,r)=>s+r.attempts,0),yards=perGame.reduce((s,r)=>s+r.yards,0);
 if(!count(attempts)||!Number.isSafeInteger(yards))return held('invalid_total');
 const raw={games:5,attempts,yards,attemptsMean:attempts/5,yardsMean:yards/5,yardsPerCarry:attempts?yards/attempts:null,perGame};
 let quality=held('missing_or_unverified_pregame_baseline');
 if(ordered.every(({row:r,start})=>{const b=r.offenseBaseline;return b?.verified===true&&Number.isFinite(ts(b.observedAt))&&ts(b.observedAt)<start&&count(b.games)&&b.games>0&&Number.isFinite(b.attemptsMean)&&b.attemptsMean>=0&&Number.isFinite(b.yardsPerCarry)&&distinctIds(b.excludedGameIds)&&b.excludedGameIds.includes(r.gameId);})){ 
  const expectedAttempts=ordered.reduce((s,{row:r})=>s+r.offenseBaseline.attemptsMean,0);
  const expectedYardsAtObservedVolume=ordered.reduce((s,{row:r})=>s+r.halfbackAttempts*r.offenseBaseline.yardsPerCarry,0);
  if(Number.isFinite(expectedAttempts)&&Number.isFinite(expectedYardsAtObservedVolume))quality={status:'ok',attemptsResidualMean:(attempts-expectedAttempts)/5,yardsPerCarryResidual:attempts?(yards-expectedYardsAtObservedVolume)/attempts:null};
 }
 const validFront=(f,limit)=>f?.verified===true&&Number.isFinite(ts(f.observedAt))&&ts(f.observedAt)<limit&&distinctIds(f.availableIds)&&f.availableIds.length>0;
 let personnel=held('missing_or_unverified_front');
 if(validFront(currentFront,end)&&ordered.every(({row:r,start})=>validFront(r.front,start))&&ts(currentFront.observedAt)>=ts(ordered[4].row.finalAt)){
  const previous=ordered[4].row.front.availableIds, current=currentFront.availableIds;
  personnel={status:'ok',referenceGameId:ordered[4].row.gameId,removedIds:previous.filter(x=>!current.includes(x)).sort(),addedIds:current.filter(x=>!previous.includes(x)).sort(),historicalFronts:ordered.map(({row:r})=>({gameId:r.gameId,availableIds:[...r.front.availableIds]}))};
 }
 return {status:'ok',raw,quality,personnel};
}
module.exports={opponentOpportunity};
