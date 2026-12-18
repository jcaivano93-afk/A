'use strict';
const fs = require('fs');
const path = require('path');
const N = require('./normalize');
const { normalizePosition } = require('./prop-catalog');
const DATA = path.join(__dirname, 'data');
const LAST_WEEK = Number(process.env.NFL_LAST_WEEK || 14);
const clean = v => v == null ? '' : String(v).trim();
const teamOf = r => clean(r && (r.team || r.club || r.club_code || r.team_abbr)).toUpperCase();
const gsisOf = r => clean(r && (r.gsis_id || r.player_gsis_id || r.player_id));
const espnOf = r => clean(r && r.espn_id);
const nameOf = r => clean(r && (r.full_name || r.player_name || r.name));
const nameKey = s => clean(s).toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\b(jr|sr|ii|iii|iv|v)\b/g,' ').replace(/\s+/g,' ').trim();
const index = (rows, keyFn) => {
  const out = new Map();
  for (const row of rows || []) { const key=keyFn(row); if (!key) continue; if(!out.has(key)) out.set(key,[]); out.get(key).push(row); }
  return out;
};
const count = (obj,key) => { const k=key || '(blank)'; obj[k]=(obj[k]||0)+1; };
const rankOf = r => { const v=r && (r.pos_rank ?? r.depth_team ?? r.depth_rank ?? r.rank); return v==null || v==='' || !Number.isFinite(Number(v)) ? null : Number(v); };
function auditRoleFamily(value){
 const p=clean(value).toUpperCase();
 if(['OLB','WLB','SLB','ROLB','LOLB','EDGE','ED','DE','LDE','RDE'].includes(p))return 'EDGE';
 if(['DL','DT','NT','LDT','RDT','INTERIOR_LINE'].includes(p))return 'DL_INTERIOR';
 if(['ILB','MLB','RILB','LILB','LB'].includes(p))return 'LB_INTERIOR';
 if(['CB','LCB','RCB','S','FS','SS','DB','NB','SAF','SAFETY','SLOT_CB'].includes(p))return 'DB';
 if(['RB'].includes(p))return 'RB';
 if(['FB'].includes(p))return 'FB';
 if(['TE'].includes(p))return 'TE';
 if(['WR','SLOT_WR'].includes(p))return 'WR';
 if(['QB'].includes(p))return 'QB';
 if(['OL','LT','LG','C','RG','RT','OT','OG','T','G'].includes(p))return 'OL';
 if(['K','PK','FK'].includes(p))return 'K';
 if(['P','FH'].includes(p))return 'P';
 if(['LS','FLS','PLS'].includes(p))return 'LS';
 return null;
}
function buildTeamSnapshotHistory(rows){
  const byTimestamp=new Map();
  for(const row of rows||[]){
    const ms=Date.parse(row.dt||'');
    if(!Number.isFinite(ms))continue;
    if(!byTimestamp.has(ms))byTimestamp.set(ms,[]);
    byTimestamp.get(ms).push(row);
  }
  return {byTimestamp,timestamps:[...byTimestamp.keys()].sort((a,b)=>a-b)};
}
function selectSnapshotAt(history,kickoffMs){
  const times=history?.timestamps||[];
  let low=0,high=times.length-1,best=-1;
  while(low<=high){
    const mid=(low+high)>>1;
    if(times[mid]<=kickoffMs){best=mid;low=mid+1;}else high=mid-1;
  }
  if(best<0)return {rows:[],snapshotDt:null};
  const ms=times[best];
  return {rows:history.byTimestamp.get(ms)||[],snapshotDt:new Date(ms).toISOString()};
}
function selectTeamSnapshot(charts,team,kickoffMs){
  return selectSnapshotAt(buildTeamSnapshotHistory((charts||[]).filter(r=>teamOf(r)===team)),kickoffMs);
}
function buildAudit({weekly_rosters=[],depth_charts=[],schedules=[],players=[]}={}) {
  const games=N.normalizeSchedules(schedules).filter(g=>Number(g.week)>=1 && Number(g.week)<=LAST_WEEK && String(g.season_type||g.game_type||'REG').toUpperCase()==='REG');
  const rosterIndex=index(weekly_rosters,r=>Number(r.week)+'|'+teamOf(r));
  const chartIndex=index(depth_charts,teamOf);
  const fullIndexesByTeam=new Map([...chartIndex.entries()].map(([team,rows])=>[team,{byGsis:index(rows,gsisOf),byEspn:index(rows,espnOf),byName:index(rows,row=>nameKey(row.player_name))}]));
  const snapshotHistoryByTeam=new Map([...chartIndex.entries()].map(([team,rows])=>[team,buildTeamSnapshotHistory(rows)]));
  const rosterByIt=index(weekly_rosters,r=>clean(r.gsis_it_id));
  const rosterByGsis=index(weekly_rosters,gsisOf);
  const rosterByEspn=index(weekly_rosters,espnOf);
  const playersByGsis=index(players,gsisOf);
  const records=[];
  const totals={rosterRows:0,rosterRowsWithGsisId:0,missingRosterGsisId:0,recoveredByGsisItId:0,recoveredByEspnOnly:0,gsisMatches:0,espnMatches:0,gsisEspnConflicts:0,ambiguousMatches:0,noPregameMatch:0,positionExactRaw:0,positionNormalizedEquivalent:0,positionRoleDifferences:0};
  const byRosterPosition={},byStatus={},byMismatchPair={},byNormalizedMismatchPair={},byMissingReason={},byPositionStatus={},byRoleReconciliationClass={},byUnresolvedRolePair={},byPositionRoleReconciliation={},byPositionMissingReason={};
  for(const game of games){
    const kickoff=Date.parse(game.kickoff_iso||''); if(!Number.isFinite(kickoff)) continue;
    const latestSnapshotsByTeam=new Map();
    for(const [snapshotTeam,history] of snapshotHistoryByTeam.entries()){
      const snapshot=selectSnapshotAt(history,kickoff);
      latestSnapshotsByTeam.set(snapshotTeam,{...snapshot,byGsis:index(snapshot.rows,gsisOf),byEspn:index(snapshot.rows,espnOf)});
    }
    for(const team of [clean(game.home_team).toUpperCase(),clean(game.away_team).toUpperCase()]){
      const roster=rosterIndex.get(Number(game.week)+'|'+team)||[];
      const snap=latestSnapshotsByTeam.get(team)||{rows:[],snapshotDt:null,byGsis:new Map(),byEspn:new Map()};
      const byGsis=snap.byGsis,byEspn=snap.byEspn;
      const full=chartIndex.get(team)||[];
      const fullIndexes=fullIndexesByTeam.get(team)||{byGsis:new Map(),byEspn:new Map(),byName:new Map()};
      const fullGsis=fullIndexes.byGsis,fullEspn=fullIndexes.byEspn;
      for(const r of roster){
        const rGsis=gsisOf(r),rEspn=espnOf(r),it=clean(r.gsis_it_id),rName=nameOf(r),rPos=clean(r.position).toUpperCase();
        let canonical=rGsis,identitySource=rGsis?'weekly_roster_gsis_id':'missing',recovery=null;
        let recoveryEvidenceWeeks=[];
        if(!canonical&&it){
          const prior=(rosterByIt.get(it)||[]).filter(x=>Number(x.week)<Number(game.week)&&gsisOf(x)&&nameKey(nameOf(x))===nameKey(rName));
          const ids=[...new Set(prior.map(gsisOf))];
          if(ids.length===1){
            const masterRows=playersByGsis.get(ids[0])||[];
            const master=masterRows.length===1?masterRows[0]:null;
            if(master&&nameKey(master.display_name||master.full_name||master.name)===nameKey(rName)){
              canonical=ids[0];identitySource='prior_week_roster_gsis_it_id_plus_name_and_player_master';
              recovery='gsis_it_id_prior_week_name_player_master_verified';
              recoveryEvidenceWeeks=[...new Set(prior.filter(x=>gsisOf(x)===canonical).map(x=>Number(x.week)))].sort((a,b)=>a-b);
            } else recovery=masterRows.length>1?'gsis_it_id_player_master_ambiguous':'gsis_it_id_player_master_name_conflict';
          } else recovery=ids.length>1?'gsis_it_id_prior_week_ambiguous':'no_prior_week_gsis_it_id_match';
        }
        const gm=canonical?(byGsis.get(canonical)||[]):[],em=rEspn?(byEspn.get(rEspn)||[]):[];
        const uniqueGsis=rows=>[...new Set(rows.map(gsisOf).filter(Boolean))];
        const gsisIds=uniqueGsis(gm),espnGsisIds=uniqueGsis(em);
        let status='no_pregame_identity_match',matchedRows=[],matchBy=null;
        if(gsisIds.length>1||espnGsisIds.length>1) status='ambiguous_identity_match';
        else if(gsisIds.length===1&&espnGsisIds.length===1&&gsisIds[0]!==espnGsisIds[0]) status='gsis_espn_identity_conflict';
        else if(gsisIds.length===1){
          matchedRows=gm.filter(x=>gsisOf(x)===gsisIds[0]);matchBy='gsis_id';
          const chartEspnIds=[...new Set(matchedRows.map(espnOf).filter(Boolean))];
          if(rEspn&&chartEspnIds.length&&!chartEspnIds.includes(rEspn)) status='gsis_espn_identity_conflict';
          else status=recovery?'identity_recovered_and_matched':'gsis_identity_match';
        } else if(espnGsisIds.length===1){
          matchedRows=em.filter(x=>gsisOf(x)===espnGsisIds[0]);matchBy='espn_id';
          status=canonical&&espnGsisIds[0]!==canonical?'gsis_espn_identity_conflict':'espn_identity_match';
          if(!canonical) recovery='espn_id_unique_same_team';
        }
        const dPositions=[...new Set(matchedRows.map(x=>clean(x.pos_abb||x.position).toUpperCase()).filter(Boolean))];
        const master=canonical&&(playersByGsis.get(canonical)||[]).length===1?playersByGsis.get(canonical)[0]:null;
        const rNorm=rPos?normalizePosition(rPos):'';
        const rawPositionMatch=matchedRows.some(x=>clean(x.pos_abb||x.position).toUpperCase()===rPos);
        const normalizedPositionMatch=matchedRows.some(x=>normalizePosition(clean(x.pos_abb||x.position))===rNorm);
        const positionClass=!matchedRows.length?'not_assessed':rawPositionMatch?'exact_raw_position':
          normalizedPositionMatch?'normalized_label_equivalent':'position_role_difference';
        const relevantRankRows=matchedRows.filter(x=>{
          const p=clean(x.pos_abb||x.position).toUpperCase();
          return p===rPos||normalizePosition(p)===rNorm;
        });
        const relevantRanks=relevantRankRows.map(rankOf).filter(x=>x!=null);
        const dNames=[...new Set(matchedRows.map(x=>clean(x.pos_name)).filter(Boolean))];
        const dGroups=[...new Set(matchedRows.map(x=>clean(x.pos_grp)).filter(Boolean))];
        const depthChartRoleFamily=auditRoleFamily(r.depth_chart_position);
        const ngsRoleFamily=auditRoleFamily(r.ngs_position);
        const masterRoleFamily=master?auditRoleFamily(master.position):null;
        const depthChartRoleFamilies=[...new Set(dPositions.map(auditRoleFamily).filter(Boolean))];
        const roleCorroboratedByDepthChartPosition=Boolean(depthChartRoleFamily&&depthChartRoleFamilies.includes(depthChartRoleFamily));
        const roleCorroboratedByNgs=Boolean(ngsRoleFamily&&depthChartRoleFamilies.includes(ngsRoleFamily));
        const masterRoleCorroboratesChart=Boolean(masterRoleFamily&&depthChartRoleFamilies.includes(masterRoleFamily));
        const roleReconciliationClass=!matchedRows.length?'not_assessed':
          positionClass==='exact_raw_position'?'exact_raw_position':
          positionClass==='normalized_label_equivalent'?'normalized_label_equivalent':
          roleCorroboratedByDepthChartPosition||roleCorroboratedByNgs?'corroborated_roster_or_scheme_role':
          masterRoleCorroboratesChart?'current_player_master_role_hint':'unresolved_role_difference';
        const dSlots=[...new Set(matchedRows.map(x=>clean(x.pos_slot)).filter(Boolean))];
        const dRanks=[...new Set(matchedRows.map(rankOf).filter(x=>x!=null))];
        let missingReason=null,nameCandidateRows=[],otherTeamCandidates=[];
        if(!matchedRows.length){
          const beforeG=canonical?(fullGsis.get(canonical)||[]).filter(x=>Date.parse(x.dt||'')<=kickoff):[];
          const afterG=canonical?(fullGsis.get(canonical)||[]).filter(x=>Date.parse(x.dt||'')>kickoff):[];
          const beforeE=rEspn?(fullEspn.get(rEspn)||[]).filter(x=>Date.parse(x.dt||'')<=kickoff):[];
          const afterE=rEspn?(fullEspn.get(rEspn)||[]).filter(x=>Date.parse(x.dt||'')>kickoff):[];
          const nameRows=fullIndexes.byName.get(nameKey(rName))||[];
          nameCandidateRows=nameRows.filter(x=>Date.parse(x.dt||'')<=kickoff).map(x=>({
            playerName:clean(x.player_name),team:teamOf(x),gsisId:gsisOf(x)||null,espnId:espnOf(x)||null,
            position:clean(x.pos_abb||x.position)||null,rank:rankOf(x),dt:clean(x.dt)||null
          }));
          const nameRowsAfter=nameRows.filter(x=>Date.parse(x.dt||'')>kickoff);
          const otherByKey=new Map();
          const rosterHistory=canonical?(rosterByGsis.get(canonical)||[]):rEspn?(rosterByEspn.get(rEspn)||[]):[];
          const priorRosterTeams=new Set(rosterHistory.filter(x=>Number(x.week)<Number(game.week)).map(teamOf));
          const sameWeekRosterTeams=new Set(rosterHistory.filter(x=>Number(x.week)===Number(game.week)).map(teamOf));
          for(const [otherTeam,otherIndexes] of latestSnapshotsByTeam.entries()){
            if(otherTeam===team)continue;
            const candidates=[
              ...(canonical?(otherIndexes.byGsis.get(canonical)||[]).map(x=>({row:x,basis:'gsis_id'})):[]),
              ...(rEspn?(otherIndexes.byEspn.get(rEspn)||[]).map(x=>({row:x,basis:'espn_id'})):[])
            ];
            for(const candidate of candidates){
              const x=candidate.row;
              const key=[teamOf(x),gsisOf(x),espnOf(x),clean(x.dt),clean(x.pos_abb||x.position)].join('|');
              if(!otherByKey.has(key))otherByKey.set(key,{matchBasis:candidate.basis,playerName:clean(x.player_name),team:teamOf(x),
                gsisId:gsisOf(x)||null,espnId:espnOf(x)||null,position:clean(x.pos_abb||x.position)||null,rank:rankOf(x),dt:clean(x.dt)||null,
                teamHistoryClass:sameWeekRosterTeams.has(otherTeam)?'same_week_roster_other_team':priorRosterTeams.has(otherTeam)?'former_team_in_prior_roster_history':'no_prior_roster_history_for_other_team'});
            }
          }
          otherTeamCandidates=[...otherByKey.values()];
          missingReason=['gsis_it_id_prior_week_ambiguous','gsis_it_id_player_master_ambiguous','gsis_it_id_player_master_name_conflict'].includes(recovery)?'gsis_it_id_recovery_conflict':
            otherTeamCandidates.some(x=>x.teamHistoryClass!=='former_team_in_prior_roster_history')?'identity_in_other_team_latest_snapshot':
            otherTeamCandidates.length&&otherTeamCandidates.every(x=>x.teamHistoryClass==='former_team_in_prior_roster_history')?'former_team_depth_chart_history':
            beforeG.length||beforeE.length?'present_before_kickoff_not_in_latest_snapshot':
            afterG.length||afterE.length?'only_present_after_kickoff':
            nameCandidateRows.length?'name_team_candidate_manual_review':
            nameRowsAfter.length?'name_candidate_only_after_kickoff':
            !snap.rows.length?'no_team_snapshot_before_kickoff':
            !rGsis&&!rEspn&&!canonical?'no_gsis_espn_or_recovered_id':'no_same_team_identity_in_source';
        }
        const chartGsis=matchedRows.length?gsisOf(matchedRows[0]):'';
        const chartMaster=chartGsis&&(playersByGsis.get(chartGsis)||[]).length===1?playersByGsis.get(chartGsis)[0]:null;
        const chartMasterEspn=chartMaster?espnOf(chartMaster):'';
        const chartEspnIds=[...new Set(matchedRows.map(espnOf).filter(Boolean))];
        const chartMasterConflict=Boolean(chartMasterEspn&&chartEspnIds.some(id=>id!==chartMasterEspn));
        const row={gameId:String(game.game_id),week:Number(game.week),kickoffIso:game.kickoff_iso,team,snapshotDt:snap.snapshotDt,
          playerName:rName,rosterGsisId:rGsis||null,rosterEspnId:rEspn||null,rosterGsisItId:it||null,
          identityRecoveryEvidenceWeeks:recoveryEvidenceWeeks,nameCandidateRows,otherTeamCandidates,
          canonicalGsisId:canonical||null,identitySource,identityRecovery:recovery,identityMatchBy:matchBy,status,missingReason,
          rosterPosition:rPos||null,rosterDepthChartPosition:clean(r.depth_chart_position)||null,rosterNgsPosition:clean(r.ngs_position)||null,
          depthChartPosition:dPositions.join(';')||null,depthChartPositions:dPositions,
          depthChartPositionName:dNames.join(';')||null,depthChartPositionNames:dNames,
          depthChartGroup:dGroups.join(';')||null,depthChartGroups:dGroups,depthChartSlot:dSlots.join(';')||null,depthChartSlots:dSlots,
          depthChartRank:relevantRanks.length?Math.min(...relevantRanks):null,depthChartRanks:dRanks,depthChartRows:matchedRows.length,
          positionClass,roleReconciliationClass,roleCorroboratedByDepthChartPosition,roleCorroboratedByNgs,masterRoleCorroboratesChart,
          rosterDepthChartRoleFamily:depthChartRoleFamily,rosterNgsRoleFamily:ngsRoleFamily,masterRoleFamily,depthChartRoleFamilies,
          rosterNormalizedPosition:rNorm||null,depthNormalizedPositions:[...new Set(dPositions.map(normalizePosition))],
          depthChartMasterName:chartMaster?clean(chartMaster.display_name||chartMaster.full_name)||null:null,
          depthChartMasterEspnId:chartMasterEspn||null,depthChartEspnIds:chartEspnIds,depthChartGsisEspnMasterConflict:chartMasterConflict,
          playerMasterName:master?clean(master.display_name||master.full_name)||null:null,playerMasterPosition:master?clean(master.position)||null:null};
        records.push(row);totals.rosterRows++;count(byRosterPosition,rPos);count(byStatus,status);
        if(rGsis)totals.rosterRowsWithGsisId++;else totals.missingRosterGsisId++;
        if(recovery==='gsis_it_id_prior_week_name_player_master_verified')totals.recoveredByGsisItId++;
        if(recovery==='espn_id_unique_same_team')totals.recoveredByEspnOnly++;
        if(status==='gsis_identity_match'||status==='identity_recovered_and_matched')totals.gsisMatches++;
        if(status==='espn_identity_match')totals.espnMatches++;
        if(status==='gsis_espn_identity_conflict')totals.gsisEspnConflicts++;
        if(chartMasterConflict)totals.depthChartMasterConflicts=(totals.depthChartMasterConflicts||0)+1;
        if(status==='ambiguous_identity_match')totals.ambiguousMatches++;
        if(status==='no_pregame_identity_match')totals.noPregameMatch++;
        if(positionClass==='exact_raw_position')totals.positionExactRaw++;
        if(positionClass==='normalized_label_equivalent')totals.positionNormalizedEquivalent++;
        if(positionClass==='position_role_difference'){totals.positionRoleDifferences++;for(const dPos of dPositions){count(byMismatchPair,rPos+' -> '+dPos);count(byNormalizedMismatchPair,rNorm+' -> '+normalizePosition(dPos));}}
        count(byRoleReconciliationClass,roleReconciliationClass);
        if(!byPositionRoleReconciliation[rPos])byPositionRoleReconciliation[rPos]={};count(byPositionRoleReconciliation[rPos],roleReconciliationClass);
        if(roleReconciliationClass==='corroborated_roster_or_scheme_role')totals.roleCorroboratedPositionDifferences=(totals.roleCorroboratedPositionDifferences||0)+1;
        if(roleReconciliationClass==='current_player_master_role_hint')totals.currentMasterRoleHintDifferences=(totals.currentMasterRoleHintDifferences||0)+1;
        if(roleReconciliationClass==='unresolved_role_difference'){totals.unresolvedPositionRoleDifferences=(totals.unresolvedPositionRoleDifferences||0)+1;for(const dPos of dPositions)count(byUnresolvedRolePair,rPos+' -> '+dPos);}
        if(missingReason){count(byMissingReason,missingReason);if(!byPositionMissingReason[rPos])byPositionMissingReason[rPos]={};count(byPositionMissingReason[rPos],missingReason);}
        if(otherTeamCandidates.length)totals.otherTeamIdentityCandidates=(totals.otherTeamIdentityCandidates||0)+1;
        if(otherTeamCandidates.length&&otherTeamCandidates.every(x=>x.teamHistoryClass==='former_team_in_prior_roster_history'))totals.formerTeamDepthChartHistory=(totals.formerTeamDepthChartHistory||0)+1;
        if(!byPositionStatus[rPos])byPositionStatus[rPos]={};count(byPositionStatus[rPos],status);
      }
    }
  }
  return {metadata:{season:2026,lastWeek:LAST_WEEK,generatedAt:new Date().toISOString(),
    snapshotRule:'Latest complete team snapshot with dt at or before target kickoff; cross-team identity checks use each other team\'s latest complete snapshot at that same cutoff.',
    identityRule:'GSIS primary; ESPN corroborates; missing GSIS can be recovered only from a unique prior-week weekly-roster gsis_it_id plus exact normalized name confirmed by the canonical players master. No future-week crosswalk evidence is used. Same-team identity misses are separately checked against cross-team latest complete snapshots at target kickoff; name-only candidates are restricted to pre-kickoff rows. Conflicts and ambiguous matches remain unresolved.',
    positionRule:'Keep roster position and depth-chart role separate. Role differences are corroborated when the weekly roster depth_chart_position or NGS role agrees with the depth-chart role family (including edge-role variants). The current canonical player-master position is reported only as a separate audit-time hint, not historical pregame evidence or a production position remap.',
    identityMasterVintage:'Canonical players master is fetched at audit time and is used only as an audit-time identity/role hint; it is not treated as historically available pregame information or fed into predictions.',
    predictionLogicChanged:false},totals,byRosterPosition,byStatus,byPositionStatus,byMismatchPair,byNormalizedMismatchPair,byMissingReason,byRoleReconciliationClass,byUnresolvedRolePair,byPositionRoleReconciliation,byPositionMissingReason,records};
}
function csvEscape(v){const s=v==null?'':typeof v==='object'?JSON.stringify(v):String(v);return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}
function writeOutputs(report,outDir=path.join(DATA,'player-position-linkage-audit')){
  fs.mkdirSync(outDir,{recursive:true});
  const jsonPath=path.join(outDir,'report.json'),csvPath=path.join(outDir,'all-player-rows.csv');
  fs.writeFileSync(jsonPath,JSON.stringify(report,null,2));
  const cols=Object.keys(report.records[0]||{});
  fs.writeFileSync(csvPath,[cols.join(','),...report.records.map(r=>cols.map(k=>csvEscape(r[k])).join(','))].join('\n'));
  return {jsonPath,csvPath,rows:report.records.length};
}
function main(){
  const manifest=JSON.parse(fs.readFileSync(path.join(DATA,'manifest.json'),'utf8'));
  if(manifest.ok!==true||Number(manifest.season)!==2026)throw new Error('Requires validated 2026 data manifest.');
  const raw={};
  for(const name of ['weekly_rosters','depth_charts','schedules','players']){
    if(!manifest.sources?.[name])throw new Error('Manifest missing '+name);
    raw[name]=JSON.parse(fs.readFileSync(path.join(DATA,name+'.json'),'utf8'));
  }
  if(raw.weekly_rosters.length&&!Object.prototype.hasOwnProperty.call(raw.weekly_rosters[0],'gsis_it_id'))
    throw new Error('Weekly roster source is missing gsis_it_id, which is required for identity reconciliation.');
  const report=buildAudit(raw),output=writeOutputs(report);
  console.log(JSON.stringify({output,totals:report.totals,byRosterPosition:report.byRosterPosition,byStatus:report.byStatus,
    byPositionStatus:report.byPositionStatus,byMismatchPair:report.byMismatchPair,byMissingReason:report.byMissingReason},null,2));
}
if(require.main===module)main();
module.exports={buildAudit,selectTeamSnapshot,normalizeName:nameKey,writeOutputs};
