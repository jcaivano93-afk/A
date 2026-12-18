'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {buildAudit,selectTeamSnapshot}=require('./audit-player-position-linkage');

test('selects only the latest complete team snapshot before kickoff',()=>{
 const rows=[{team:'AAA',dt:'2026-09-01T10:00:00Z',gsis_id:'p1',pos_abb:'RB'},
 {team:'AAA',dt:'2026-09-02T10:00:00Z',gsis_id:'p1',pos_abb:'FB'},
 {team:'AAA',dt:'2026-09-03T10:00:00Z',gsis_id:'p2',pos_abb:'WR'}];
 const got=selectTeamSnapshot(rows,'AAA',Date.parse('2026-09-02T12:00:00Z'));
 assert.equal(got.snapshotDt,'2026-09-02T10:00:00.000Z');assert.deepEqual(got.rows.map(x=>x.gsis_id),['p1']);
});
test('does not silently trust conflicting GSIS and ESPN identifiers',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'CB',full_name:'Casey Example',gsis_id:'g1',espn_id:'e1'}],
 depth_charts:[{team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Casey Example',gsis_id:'g1',espn_id:'e2',pos_abb:'CB'},
 {team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Other Person',gsis_id:'g2',espn_id:'e1',pos_abb:'CB'}]});
 assert.equal(report.records[0].status,'gsis_espn_identity_conflict');assert.equal(report.totals.gsisEspnConflicts,1);
});
test('recovers missing GSIS only with unique gsis_it_id and exact normalized name',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:2,season_type:'REG',kickoff_iso:'2026-09-17T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'RB',full_name:'Jordan Sample',gsis_id:'g1',gsis_it_id:'it1'},
 {week:2,team:'AAA',position:'RB',full_name:'Jordan Sample',gsis_it_id:'it1'}],
 depth_charts:[{team:'AAA',dt:'2026-09-16T00:00:00Z',player_name:'Jordan Sample',gsis_id:'g1',pos_abb:'RB',pos_rank:1}],
 players:[{gsis_id:'g1',display_name:'Jordan Sample',position:'RB'}]});
 assert.equal(report.records[0].status,'identity_recovered_and_matched');assert.equal(report.totals.recoveredByGsisItId,1);
 assert.deepEqual(report.records[0].identityRecoveryEvidenceWeeks,[1]);
});
test('distinguishes normalized label equivalence from a real role difference',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'DL',full_name:'Defender One',gsis_id:'g1'},{week:1,team:'AAA',position:'RB',full_name:'Runner Two',gsis_id:'g2'}],
 depth_charts:[{team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Defender One',gsis_id:'g1',pos_abb:'DE'},
 {team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Runner Two',gsis_id:'g2',pos_abb:'FB'}]});
 assert.equal(report.records[0].positionClass,'normalized_label_equivalent');
 assert.equal(report.records[1].positionClass,'position_role_difference');
});

test('flags a depth-chart GSIS/ESPN pair that conflicts with the canonical players master',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'DT',full_name:'Jordan New Player',gsis_id:'old-id'}],
 depth_charts:[{team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Jordan New Player',gsis_id:'old-id',espn_id:'new-espn',pos_abb:'DT'}],
 players:[{gsis_id:'old-id',espn_id:'old-espn',display_name:'Jordan Veteran',position:'DT'}]});
 assert.equal(report.records[0].depthChartGsisEspnMasterConflict,true);
 assert.equal(report.totals.depthChartMasterConflicts,1);
});

test('does not use a future weekly-roster identifier to repair an earlier target week',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'RB',full_name:'Jordan Sample',gsis_it_id:'it1'},
 {week:2,team:'AAA',position:'RB',full_name:'Jordan Sample',gsis_id:'g1',gsis_it_id:'it1'}],
 depth_charts:[{team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Jordan Sample',gsis_id:'g1',pos_abb:'RB',pos_rank:1}],
 players:[{gsis_id:'g1',display_name:'Jordan Sample',position:'RB'}]});
 assert.equal(report.records[0].status,'no_pregame_identity_match');
 assert.equal(report.records[0].missingReason,'name_team_candidate_manual_review');
});

test('multiple depth-chart slots for one GSIS ID are one identity, not ambiguous',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'OL',full_name:'Linemen One',gsis_id:'g1',espn_id:'e1'}],
 depth_charts:[
 {team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Linemen One',gsis_id:'g1',espn_id:'e1',pos_abb:'LT',pos_slot:'LT',pos_rank:1},
 {team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Linemen One',gsis_id:'g1',espn_id:'e1',pos_abb:'LG',pos_slot:'LG',pos_rank:2},
 ],
 players:[{gsis_id:'g1',espn_id:'e1',display_name:'Linemen One',position:'OL'}]});
 assert.equal(report.records[0].status,'gsis_identity_match');
 assert.equal(report.records[0].depthChartRows,2);
 assert.deepEqual(report.records[0].depthChartPositions,['LT','LG']);
 assert.equal(report.records[0].positionClass,'normalized_label_equivalent');
 assert.equal(report.totals.ambiguousMatches,0);
});

test('corroborates edge-role variants without rewriting the roster position',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'LB',depth_chart_position:'OLB',ngs_position:'EDGE',full_name:'Edge Defender',gsis_id:'g1',espn_id:'e1'}],
 depth_charts:[{team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Edge Defender',gsis_id:'g1',espn_id:'e1',pos_abb:'LDE',pos_rank:1}],
 players:[{gsis_id:'g1',espn_id:'e1',display_name:'Edge Defender',position:'LB'}]});
 assert.equal(report.records[0].rosterPosition,'LB');
 assert.equal(report.records[0].positionClass,'position_role_difference');
 assert.equal(report.records[0].roleReconciliationClass,'corroborated_roster_or_scheme_role');
 assert.equal(report.totals.unresolvedPositionRoleDifferences||0,0);
});
test('leaves a role mismatch unresolved when neither roster role field corroborates it',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'RB',depth_chart_position:'FB',ngs_position:'FB',full_name:'Hybrid Player',gsis_id:'g1',espn_id:'e1'}],
 depth_charts:[{team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Hybrid Player',gsis_id:'g1',espn_id:'e1',pos_abb:'TE',pos_rank:1}],
 players:[{gsis_id:'g1',espn_id:'e1',display_name:'Hybrid Player',position:'RB'}]});
 assert.equal(report.records[0].roleReconciliationClass,'unresolved_role_difference');
 assert.equal(report.totals.unresolvedPositionRoleDifferences,1);
});

test('flags an exact player identifier found on another team without auto-reassigning it',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'CCC'}],
 weekly_rosters:[{week:1,team:'AAA',position:'WR',full_name:'Moved Player',gsis_id:'g1',espn_id:'e1'}],
 depth_charts:[{team:'BBB',dt:'2026-09-09T00:00:00Z',player_name:'Moved Player',gsis_id:'g1',espn_id:'e1',pos_abb:'WR',pos_rank:1}],
 players:[{gsis_id:'g1',espn_id:'e1',display_name:'Moved Player',position:'WR'}]});
 assert.equal(report.records[0].status,'no_pregame_identity_match');
 assert.equal(report.records[0].missingReason,'identity_in_other_team_latest_snapshot');
 assert.equal(report.records[0].otherTeamCandidates[0].team,'BBB');
});
test('does not use a same-name depth-chart row published only after kickoff',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'WR',full_name:'Future Name',gsis_id:'g1'}],
 depth_charts:[{team:'AAA',dt:'2026-09-11T00:00:00Z',player_name:'Future Name',gsis_id:'g1',pos_abb:'WR',pos_rank:1}],
 players:[{gsis_id:'g1',display_name:'Future Name',position:'WR'}]});
 assert.equal(report.records[0].missingReason,'only_present_after_kickoff');
 assert.deepEqual(report.records[0].nameCandidateRows,[]);
});

test('records current player-master role support as a hint, not a historical roster correction',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'BBB'}],
 weekly_rosters:[{week:1,team:'AAA',position:'LB',depth_chart_position:'OLB',full_name:'Safety Hybrid',gsis_id:'g1'}],
 depth_charts:[{team:'AAA',dt:'2026-09-09T00:00:00Z',player_name:'Safety Hybrid',gsis_id:'g1',pos_abb:'SS',pos_rank:1}],
 players:[{gsis_id:'g1',display_name:'Safety Hybrid',position:'SAF'}]});
 assert.equal(report.records[0].roleReconciliationClass,'current_player_master_role_hint');
 assert.equal(report.records[0].masterRoleCorroboratesChart,true);
 assert.equal(report.records[0].rosterPosition,'LB');
 assert.equal(report.totals.currentMasterRoleHintDifferences,1);
});

test('classifies a prior-team depth-chart row as former-team history, not a current identity conflict',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'CCC'}],
 weekly_rosters:[{week:0,team:'BBB',position:'WR',full_name:'Moved Player',gsis_id:'g1',espn_id:'e1'},
 {week:1,team:'AAA',position:'WR',full_name:'Moved Player',gsis_id:'g1',espn_id:'e1'}],
 depth_charts:[{team:'BBB',dt:'2026-09-09T00:00:00Z',player_name:'Moved Player',gsis_id:'g1',espn_id:'e1',pos_abb:'WR',pos_rank:1}],
 players:[{gsis_id:'g1',espn_id:'e1',display_name:'Moved Player',position:'WR'}]});
 assert.equal(report.records[0].missingReason,'former_team_depth_chart_history');
 assert.equal(report.records[0].otherTeamCandidates[0].teamHistoryClass,'former_team_in_prior_roster_history');
});
test('does not use a former-team depth-chart row after it disappears from that team latest snapshot',()=>{
 const report=buildAudit({schedules:[{game_id:'g',week:1,season_type:'REG',kickoff_iso:'2026-09-10T00:00:00Z',home_team:'AAA',away_team:'CCC'}],
 weekly_rosters:[{week:1,team:'AAA',position:'WR',full_name:'Moved Player',gsis_id:'g1',espn_id:'e1'}],
 depth_charts:[
 {team:'BBB',dt:'2026-09-08T00:00:00Z',player_name:'Moved Player',gsis_id:'g1',espn_id:'e1',pos_abb:'WR',pos_rank:1},
 {team:'BBB',dt:'2026-09-09T00:00:00Z',player_name:'Different Player',gsis_id:'g2',espn_id:'e2',pos_abb:'WR',pos_rank:1}
 ],
 players:[{gsis_id:'g1',espn_id:'e1',display_name:'Moved Player',position:'WR'}]});
 assert.equal(report.records[0].otherTeamCandidates.length,0);
 assert.notEqual(report.records[0].missingReason,'identity_in_other_team_latest_snapshot');
});
