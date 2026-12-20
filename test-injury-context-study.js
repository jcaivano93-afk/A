'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const I=require('./injury-context-study');
const kickoff='2026-12-19T22:00:00Z';
const row=(status,when,day,more={})=>({practice_status:status,date_modified:when,practice_date:day,report_primary_injury:'Knee',report_status:'',...more});
test('no missing record is proof of full practice or health',()=>{
 assert.equal(I.evidence([],kickoff,'strict').timing,'missing');
 assert.equal(I.evidence([],kickoff,'weekly').practice,'unknown');
 assert.equal(I.evidence([row('Full Participation in Practice')],kickoff,'strict').timing,'undated_held');
 let x=I.evidence([row('Full Participation in Practice')],kickoff,'weekly');
 assert.equal(x.practice,'full');assert.equal(x.timing,'weekly_time_unverified');assert.equal(x.progression,'unknown');
});
test('timestamp cutoff and timezone must be known; neither later nor invalid reports are accepted',()=>{
 const x=I.evidence([row('Full',kickoff),row('Full','2026-12-18'),row('Limited','2026-12-18T16:00:00Z')],kickoff,'strict');
 assert.equal(x.practice,'limited');assert.equal(x.rejected,2);
 assert.equal(I.evidence([row('Full','2026-12-19T23:00:00Z')],kickoff,'weekly').timing,'invalid_or_postkickoff_held');
});
test('only multiple explicit dated practices establish progression, date modified alone does not',()=>{
 let rs=[row('Did Not Participate in Practice','2026-12-16T20:00:00Z','2026-12-16'),row('Full Participation in Practice','2026-12-18T20:00:00Z','2026-12-18')];
 let x=I.evidence(rs,kickoff,'strict');assert.equal(x.progression,'improved');assert.equal(x.bodyArea,'knee');
 assert.equal(I.evidence(rs.map(r=>({...r,practice_date:null})),kickoff,'strict').progression,'unknown');
 assert.equal(I.evidence(rs.map(r=>({...r,date_modified:null})),kickoff,'weekly').timing,'conflicting');
});
test('conflicting same-timestamp status held, reported injuries not medical severity',()=>{
 const t='2026-12-18T20:00:00Z';assert.equal(I.evidence([row('Limited',t),row('Full',t)],kickoff,'strict').timing,'conflicting');
 let x=I.evidence([row('Limited',t,null,{report_primary_injury:'Ankle',practice_primary_injury:'Hamstring',report_status:'Questionable'})],kickoff,'strict');
 assert.equal(x.report,'questionable');assert.equal(x.bodyArea,'multiple_reported');
});
test('prior out proxy requires actual earlier team game and correctly linked report',()=>{
 const i=I.indexInjuries([{season:2026,week:14,team:'CHI',gsis_id:'p',report_status:'Out',date_modified:'2026-12-10T20:00:00Z'},{season:2026,week:14,team:'BUF',gsis_id:'q',report_status:'Out',date_modified:'2026-12-10T20:00:00Z'}]);
 const sched=[{week:14,game_id:'g',home_team:'CHI',away_team:'MIA',home_score:20,away_score:10,kickoff_iso:'2026-12-13T18:00:00Z'}];
 assert.equal(I.priorReport(i,'p','CHI',{week:15,kickoff},sched,'strict').priorOutReport,'prior_out_report');
 assert.equal(I.priorReport(i,'q','CHI',{week:15,kickoff},sched,'strict').priorOutReport,'unknown');
});
test('backfield share excludes duplicate, absent, unknown and target-game rows',()=>{
 const data={};const ids=[];
 for(let w=1;w<=4;w++){const id='2026_'+w+'_CHI_BUF';ids.push(id);data[id]=[{team:'CHI',position:'RB',gsis_id:'p',stats:{rush_attempts:w===4?20:10}},{team:'CHI',position:'RB',gsis_id:'q',stats:{rush_attempts:w===4?5:15}}];}
 const l={cutoff:{eligibleGameIds:ids}};data.target=[{team:'CHI',position:'RB',gsis_id:'p',stats:{rush_attempts:100}}];
 assert.equal(I.rbCarryContext('p','CHI',l,data).category,'share_up_15pp');
 data[ids[0]][1].stats.rush_attempts=null;assert.equal(I.rbCarryContext('p','CHI',l,data).category,'unknown');
});
test('market/side strata and missing/push count are tracked with distinct players',()=>{
 const base={playerGame:'g|p',gameId:'g',position:'RB',prop:'rushing_yards',side:'under',practice:'limited',bodyArea:'knee',progression:'unknown',priorOutReport:'unknown',consecutiveOutReports:'unknown',rbCarryShareChange:'unknown',line:40};
 const a=I.summarize([{...base,grade:{status:'hit',actual:20}},{...base,grade:{status:'push',actual:40}},{...base,grade:{status:'missing_actual',actual:null}}]);
 const t=a['practice|limited|RB|rushing_yards|under'];assert.equal(t.hits,1);assert.equal(t.pushes,1);assert.equal(t.missingActual,1);assert.equal(t.playerGames,1);
});
