'use strict';
// Reuse archived retrospective identities; never assert official or current roster status.
const GROUPS=['offensivePlayers','defensiveSnapRoleWatch','startingKickerRoleWatch'];
function reconcileReplayQueue(queue,report){
 if(report.season!==2026||report.reportType!=='historical_replay_not_frozen_walk_forward'||!Array.isArray(report.games))throw Error('Unexpected replay scope');
 const players=new Map();
 for(const g of report.games){
  const week=g.game?.week,gameId=g.game?.gameId;
  if(!Number.isInteger(week)||week<1||week>14||!/^2026_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(gameId??''))throw Error('Replay game outside validated window');
  for(const group of GROUPS)for(const p of g.bettingUniverseAudit?.[group]??[]){
   if(!p.name||!p.team||!/^00-\d{7}$/.test(p.gsis_id??'')||p.teamBelongsToMatchup!==true)continue;
   const key=JSON.stringify([p.name,p.team,p.gsis_id,p.position,group]);
   if(!players.has(key))players.set(key,{name:p.name,team:p.team,gsis:p.gsis_id,position:p.position,group,weeks:new Set()});
   players.get(key).weeks.add(week);
  }
 }
 return queue.map(q=>{
  const all=[...players.values()],exact=all.filter(p=>p.name===q.name);
  const historicalTeamMatch=p=>q.reportedTeam===null||p.team===q.reportedTeam;
  const matches=exact.filter(historicalTeamMatch);
  const surname=(!exact.length&&!q.name.includes(' ')&&q.reportedTeam!==null)?all.filter(p=>p.team===q.reportedTeam&&p.name.split(' ').at(-1)===q.name):[];
  const ids=new Set(matches.map(p=>p.gsis));const partialIds=new Set(surname.map(p=>p.gsis));
  const status=matches.length?(ids.size>1?'ambiguous_exact_id':q.reportedTeam===null?'exact_name_team_unknown':'exact_name_team_archive_candidate'):
   exact.length?'historical_team_conflict':surname.length?(partialIds.size>1?'ambiguous_partial_label':'partial_label_candidate_held'):'not_found';
  const candidateGsisId=status==='exact_name_team_archive_candidate'?[...ids][0]:null;
  return {...q,status,candidateGsisId,archiveCandidates:[...matches,...(matches.length?[]:exact),...surname].map(p=>({...p,weeks:[...p.weeks].sort((a,b)=>a-b)})),officialPlayerId:null,productionEligible:false};
 });
}
module.exports={reconcileReplayQueue};
