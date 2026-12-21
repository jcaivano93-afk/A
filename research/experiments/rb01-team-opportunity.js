'use strict';
// Research only. expectedGameIds must be supplied by an independently verified schedule audit.
const held=reason=>({status:'held',reason});
const id=v=>typeof v==='string'&&v.trim().length>0&&v.trim()===v;
const ts=v=>typeof v==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(v)?Date.parse(v):NaN;
const count=v=>Number.isSafeInteger(v)&&v>=0;
function teamOpportunity(rows,options={}){
 const {team,cutoff,expectedGameIds}=options;
 const end=ts(cutoff);
 if(!id(team)||!Number.isFinite(end)||!Array.isArray(rows)||!Array.isArray(expectedGameIds)||expectedGameIds.length!==5||!expectedGameIds.every(id)||new Set(expectedGameIds).size!==5)return held('invalid_schedule_window');
 const ids=new Set(expectedGameIds), selected=new Map(), starts=new Set();
 for(const row of rows){
  if(!row||typeof row!=='object')return held('invalid_row');
  if(!ids.has(row.gameId))continue;
  if(selected.has(row.gameId))return held('duplicate_game');
  const start=ts(row.kickoff), observed=ts(row.observedAt);
  if(row.team!==team||!Number.isFinite(start)||!Number.isFinite(observed)||!(start<observed&&observed<end)||row.verified!==true||!count(row.teamHalfbackCarries))return held('unverified_game');
  if(starts.has(start))return held('ambiguous_game_order');
  starts.add(start);selected.set(row.gameId,{row,start});
 }
 if(selected.size!==5)return held('missing_scheduled_game');
 const ordered=[...selected.values()].sort((a,b)=>a.start-b.start).map(x=>x.row);
 const sum=group=>group.reduce((s,r)=>s+r.teamHalfbackCarries,0);
 const earlierTotal=sum(ordered.slice(0,3)),recentTotal=sum(ordered.slice(3));
 if(!count(earlierTotal)||!count(recentTotal)||!count(earlierTotal+recentTotal))return held('invalid_total');
 const earlierMean=earlierTotal/3,recentMean=recentTotal/2;
 return {status:'ok',earlierTotal,recentTotal,earlierMean,recentMean,fiveGameMean:(earlierTotal+recentTotal)/5,delta:recentMean-earlierMean,gameIds:ordered.map(r=>r.gameId)};
}
module.exports={teamOpportunity};
