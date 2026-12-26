'use strict';
// Explicit adapters for the IND-CIN recovered v1 record shapes. No model inputs.
const {normalizeResearch}=require('./normalize-ledger');
function normalizeMatchupStats(restored) {
 const observations=[], deferred=[], errors=[];
 const rows=normalizeResearch(restored);
 for(const n of rows){
  const b=n.record,e=b.evidence??b,id=e.id??b.name??(e.player==='Seth McGowan'?'ind_mcgowan_rush_source':null);
  let count=0;
  const table=(list,columns,{scope,team=null,player=null,season=2026,provider='recovered',rename={}})=>{
   if(!Array.isArray(list)||!Array.isArray(columns)||new Set(columns).size!==columns.length){errors.push({sha256:n.sha256,id,scope,reason:'invalid_table'});return;}
   for(let i=0;i<list.length;i++){
    const row=list[i];
    if(!Array.isArray(row)||row.length!==columns.length){errors.push({sha256:n.sha256,id,scope,row:i,reason:'column_count'});continue;}
    const fields=Object.fromEntries(columns.map((c,j)=>[c,row[j]]));
    const subject=player??fields.player??null,week=fields.week??null,opponent=fields.opp??fields.opponent??null;
    for(const [field,value] of Object.entries(fields)){
     if(['week','player','opp','opponent','coverage'].includes(field))continue;
     if(value!==null && (typeof value!=='number'||!Number.isFinite(value)))continue;
     observations.push({season,team,player:subject,identityStatus:'provisional_label_mapping',officialPlayerId:null,officialGameId:null,week,opponent,coverage:fields.coverage??null,scope,provider,metric:rename[field]??field,value,recordSha256:n.sha256,recordId:id,row:i,storedAt:n.storedAt,sourceHolds:[...n.holds,...(Array.isArray(e.holds)?e.holds:[])],productionEligible:false});
     count++;
    }
   }
  };
  const playerTables=(entries,columns,scope,rename={})=>{for(const [key,team,player] of entries)table(e[key],columns,{scope,team,player,rename});};
  const defenseTables=(columns,scope)=>{for(const team of ['IND','CIN'])table(e[team],columns,{scope,team});};
  switch(id){
   case 'ind_cin_qb_consolidated_v1':
    playerTables([['Burrow','CIN','Joe Burrow'],['Richardson','IND','Anthony Richardson']],e.columns,'qb_game');
    playerTables([['BurrowUsage','CIN','Joe Burrow'],['RichardsonUsage','IND','Anthony Richardson']],e.usageColumns,'qb_usage');
    defenseTables(e.defenseColumns,'qb_defense_game');break;
   case 'ind_cin_qb_situational_recovered_v1':defenseTables(e.columns,'qb_defense_blitz_game');break;
   case 'ind_rb_routes_v1':
    playerTables([['taylor','IND','Jonathan Taylor'],['mcgowan','IND','Seth McGowan']],e.columns,'rb_receiving_game',{yards:'receiving_yards'});
    table(e.redzoneiqTaylorRoutes,['week','routes'],{scope:'rb_receiving_game',team:'IND',player:'Jonathan Taylor',provider:'RedZoneIQ'});break;
   case 'ind_rb_workload_recovered_v1':
    playerTables([['mcgowan','IND','Seth McGowan']],e.columns,'rb_usage');
    playerTables([['taylor','IND','Jonathan Taylor']],e.taylor_columns,'rb_usage');break;
   case 'ind_mcgowan_rush_source':
    table(e.rows,e.columns.split(' '),{scope:'rb_rushing_game',team:e.team,player:e.player,rename:{yards:'rushing_yards',longest:'longest_rush',TD:'rushing_td'}});break;
   case 'ind_cin_te_defense_v1':defenseTables(e.columns,'te_defense_game');break;
   case 'ind_cin_te_workload_v1':
    playerTables([['Gesicki','CIN','Mike Gesicki'],['Sample','CIN','Drew Sample'],['Endries','CIN','Endries'],['Warren','IND','Tyler Warren']],e.columns,'te_receiving_game',{rec:'receptions',yards:'receiving_yards',long:'longest_reception'});break;
   case 'ind_cin_te_advanced_v1':
    table(e.gesickiHistorical.rows,e.gesickiHistorical.columns,{scope:'te_coverage_season',team:'CIN',player:'Mike Gesicki',season:2025});
    table(e.gesickiCurrent.rows,e.gesickiCurrent.columns,{scope:'te_receiving_game',team:'CIN',player:'Mike Gesicki',rename:{yards:'receiving_yards'}});break;
   case 'ind_cin_wr_recovered_v1':table(e.rows,e.columns,{scope:'wr_coverage_window_unknown'});break;
   case 'ind_cin_wr_personnel_redzone_v1':
    table(e.redzone.rows,e.redzone.columns,{scope:'ind_redzone_window_unknown',team:'IND'});break;
   case 'ind_cin_fg_consolidated_v1':
    playerTables([['McPherson','CIN','Evan McPherson'],['Shrader','IND','Spencer Shrader']],e.columns,'kicking_game');
    defenseTables(e.defenseColumns,'kicking_defense_game');break;
   case 'ind_cin_sacks_consolidated_v1':
    playerTables([['Mafe','CIN','Boye Mafe'],['Latu','IND','Laiatu Latu'],['Adebawore','IND','Adebawore'],['Lawrence','CIN','Dexter Lawrence']],e.columns,'defensive_sacks_game');break;
  }
  // All original records remain in restored storage. Unmapped fields are not discarded there.
  deferred.push({sha256:n.sha256,id,observationCount:count,fullRecordCertified:false});
 }
 const group=new Map();
 // Only week-identified observations are comparable. Opponent-only rows and unknown
 // windows remain separate. Provider-specific metrics are not automatically merged.
 for(const o of observations){
  if(o.week===null||o.player===null)continue;
  const k=JSON.stringify([o.season,o.team,o.player,o.week,o.scope,o.metric,o.provider]);
  if(!group.has(k))group.set(k,[]);
  group.get(k).push(o);
 }
 const repeated=[],conflicts=[],providerDifferences=[];
 for(const [key,values] of group){
  if(values.length<2)continue;
  const known=new Set(values.filter(o=>o.value!==null).map(o=>o.value));
  const item={key,observations:values};
  if(known.size>1)conflicts.push(item);else repeated.push(item);
 }
 // Compare only explicitly equivalent RB opportunity fields across tables/providers.
 const rb=new Map();
 for(const o of observations){
  if(o.week===null||o.player===null||!['rb_usage','rb_rushing_game','rb_receiving_game'].includes(o.scope)||!['carries','targets','routes'].includes(o.metric)||o.value===null)continue;
  const key=JSON.stringify([o.season,o.team,o.player,o.week,o.metric]);
  if(!rb.has(key))rb.set(key,[]);
  rb.get(key).push(o);
 }
 for(const [key,values] of rb){
  if(values.length<2)continue;
  const known=new Set(values.map(o=>o.value));
  if(known.size>1)providerDifferences.push({key,observations:values});
 }
 return {observations,deferred,errors,repeated,conflicts,providerDifferences,productionEligible:false};
}
module.exports={normalizeMatchupStats};
