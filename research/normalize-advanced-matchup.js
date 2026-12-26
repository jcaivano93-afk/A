'use strict';
// Explicit parser for recovered summary arrays, never a certified model input.
const FTN_COLUMNS={
 'GP then RATE SUCC pairs IZ OZ MD PWR CTR':['GP',...['IZ','OZ','MD','PWR','CTR'].flatMap(c=>[c+'_RATE',c+'_SUCC'])],
 'GP EPA/ATT SUCC% aRYOE EXP% STF% YBCO YACO':'GP EPA/ATT SUCC% aRYOE EXP% STF% YBCO YACO'.split(' '),
 'GP DPBK RUSH SHG NH MOT PA IZ OZ MD PWR CTR':'GP DPBK RUSH SHG NH MOT PA IZ OZ MD PWR CTR'.split(' '),
 'GP then RATE YPRR EPA/RTE triples man zone single high two high':['GP',...['man','zone','single_high','two_high'].flatMap(c=>[c+'_RATE',c+'_YPRR',c+'_EPA/RTE'])],
 'GP then RATE SUCC EPA/DB triples man zone single high two high':['GP',...['man','zone','single_high','two_high'].flatMap(c=>[c+'_RATE',c+'_SUCC',c+'_EPA/DB'])]
};
function normalizeAdvancedMatchup(restored){
 const observations=[],emptyRows=[],errors=[],mappedRecords=new Set();
 for(const n of restored){
  const b=n.record,e=b.evidence??b;
  const add=(row,cols,context)=>{
   if(row===null){emptyRows.push({recordSha256:n.sha256,...context,reason:'missing_entire_row'});return;}
   if(!Array.isArray(row)||!Array.isArray(cols)||row.length!==cols.length){errors.push({recordSha256:n.sha256,...context,reason:'column_count_or_unknown_schema'});return;}
   for(let i=0;i<cols.length;i++){
    const v=row[i];if(v!==null&&(typeof v!=='number'||!Number.isFinite(v))){errors.push({recordSha256:n.sha256,...context,metric:cols[i],reason:'non_numeric_metric'});continue;}
    observations.push({recordSha256:n.sha256,recordId:e.id,...context,metric:cols[i],value:v,identityStatus:'unverified',officialPlayerId:null,officialGameId:null,sourceHolds:[...(e.holds??[]),'denominator_or_scope_certification_required'],productionEligible:false});
    mappedRecords.add(n.sha256);
   }
  };
  if(e.id==='ftn_ind_cin_20261226_v1'){
   for(const d of e.datasets??[]){
    const cols=FTN_COLUMNS[d.columns];
    for(const [label,row] of Object.entries(d.rows??{}))add(row,cols,{scope:'ftn_recovered_summary',subjectLabel:label,window:d.window,source:d.source,run:d.run,denominator:null});
   }
  }
  if(e.id==='ind_cin_te_coverage_v1'){
   for(const team of ['IND','CIN'])for(const row of e[team]??[])add(row.slice(1),e.columns.slice(1),{scope:'defender_all_position_coverage',subjectLabel:row[0],team,window:null,denominator:null});
  }
  if(e.id==='ind_week15_snap_reconciliation_v1'){
   add([e.statisticalPlays,e.participationSnaps],['statistical_plays','participation_snaps'],{scope:'gamebook_team_snap_reconciliation',subjectLabel:'IND',reportedGame:e.actualGame,window:e.date,denominator:null});
   for(const key of ['taylor','mcgowan'])add([e[key],e.participationSnaps],['participation_snaps','team_participation_snaps'],{scope:'gamebook_player_snap_reconciliation',subjectLabel:key,reportedGame:e.actualGame,window:e.date,denominator:'participation_snaps'});
   // A reported DNP is not a numeric observation and is never converted to zero.
  }
 }
 return {observations,emptyRows,errors,mappedRecords:[...mappedRecords],productionEligible:false};
}
module.exports={normalizeAdvancedMatchup};
