'use strict';
// Identity worklist only. No roster or production eligibility inferred from labels.
const NON_PLAYER_SCOPES=new Set(['qb_defense_game','qb_defense_blitz_game','kicking_defense_game','gamebook_team_snap_reconciliation']);
const RB_LABELS={Taylor:['Jonathan Taylor','IND'],McGowan:['Seth McGowan','IND'],Brown:['Chase Brown','CIN'],Perine:['Samaje Perine','CIN']};
const TEAM_LABEL=/^(IND|CIN)(?:_(?:outside|man_duo|power|counter|season|recent))?$/;
function buildIdentityQueue(basic,advanced){
 const queue=new Map(),nonPlayer=[],unclassified=[];
 for(const o of [...basic,...advanced]){
  const label=o.player??o.subjectLabel??null;
  let name=label,team=o.team??null,role='player',alias=false;
  if(NON_PLAYER_SCOPES.has(o.scope)){if(label&&o.scope!=='gamebook_team_snap_reconciliation'){unclassified.push(o);continue;}nonPlayer.push(o);continue;}
  if(o.scope==='te_defense_game'){role='opposing_receiver';team=o.opponent??null;}
  else if(o.scope==='defender_all_position_coverage')role='defender';
  else if(o.scope==='ftn_recovered_summary'){
   if(TEAM_LABEL.test(label??'')){nonPlayer.push(o);continue;}
   // Known recovered IND-CIN abbreviations only; still a provisional name mapping.
   if(!Object.hasOwn(RB_LABELS,label)){unclassified.push(o);continue;}
   [name,team]=RB_LABELS[label];alias=true;
  }else if(o.scope==='gamebook_player_snap_reconciliation'){
   if(label!=='taylor'&&label!=='mcgowan'){unclassified.push(o);continue;}
   [name,team]=RB_LABELS[label==='taylor'?'Taylor':'McGowan'];alias=true;
  }
  if(typeof name!=='string'||!name.trim()){unclassified.push(o);continue;}
  const key=JSON.stringify([name,team,role]);
  if(!queue.has(key))queue.set(key,{name,reportedTeam:team,role,labelAliases:new Set(),sourceHashes:new Set(),scopes:new Set(),observations:0,unknownValues:0,aliasObservations:0,officialPlayerId:null,productionEligible:false});
  const q=queue.get(key);q.labelAliases.add(label);q.sourceHashes.add(o.recordSha256);q.scopes.add(o.scope);q.observations++;if(o.value===null)q.unknownValues++;if(alias)q.aliasObservations++;
 }
 return {queue:[...queue.values()].map(q=>({...q,labelAliases:[...q.labelAliases],sourceHashes:[...q.sourceHashes],scopes:[...q.scopes]})),nonPlayerObservations:nonPlayer.length,unclassifiedObservations:unclassified.length,productionEligible:false};
}
module.exports={buildIdentityQueue};
