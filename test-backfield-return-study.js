'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {teamGame,study,baseline,leader,summarize}=require('./backfield-return-study');
const {indexInjuries}=require('./injury-context-study');
function game(w,players,statsOverride=null,snapsOverride=null){
 const g={game_id:'2026_'+String(w).padStart(2,'0')+'_A_B',week:w,kickoff_iso:'2026-10-'+String(w+1).padStart(2,'0')+'T17:00:00Z',home_team:'A',away_team:'B',home_score:20,away_score:21};
 const stats=statsOverride||players.map(([id,carries,targets=2,receptions=1])=>({gsis_id:id,team:'A',position:'RB',player_name:id,stats:{rush_attempts:carries,rushing_yards:carries*4,targets,receptions,receiving_yards:receptions*8}}));
 const snaps=snapsOverride||players.map(([id,carries])=>({gsis_id:id,team:'A',position:'RB',offense_snaps:Math.max(5,carries*2)}));
 return {...teamGame(g,'A',stats,snaps),gameId:g.game_id,week:w,kickoff:g.kickoff_iso,team:'A'};
}
const injury=(player,w,status='Out',practice='Limited Participation in Practice',injury='Knee')=>({season:2026,week:w,team:'A',gsis_id:player,report_status:status,practice_status:practice,report_primary_injury:injury});
test('returning back, replacement selected from prior leader, and pre-absence baseline',()=>{
 const games=[game(1,[['R',18],['T',6]]),game(2,[['R',20],['T',8]]),game(3,[['T',22],['U',4]]),game(4,[['R',10],['T',14],['U',2]])];
 const idx=indexInjuries([injury('R',3),injury('R',4,'','Full Participation in Practice')]);
 const r=study({A:games},idx),e=r.events[0];assert.equal(r.events.length,1);assert.equal(e.returning.id,'R');assert.equal(e.preAbsence.values.carries,19);assert.equal(e.returnVsBaseline.carries,-9);
 assert.equal(e.replacement.absence.id,'T');assert.equal(e.replacement.changeFromAbsence.carries,-8);assert.equal(e.replacement.changeFromBaseline.carries,7);
 assert.equal(e.currentReport.practice,'full');assert.equal(e.priorParticipation,'prior_out_report_no_observed_offense_conflict');assert.equal(e.teammates.length,2);
 assert.equal(summarize(r).all.all.replacementChange.carries.n,1);
});
test('missing adjacent team game is not skipped',()=>{
 const games=[game(1,[['R',12],['T',5]]),game(2,[]),game(3,[['R',12],['T',8]])];
 const r=study({A:games},indexInjuries([injury('R',1),injury('R',2)]));assert.equal(r.events.length,0);assert.equal(r.rejected.missing_adjacent_team_game,2);
});
test('out report is not accepted when prior game shows offensive participation',()=>{
 const games=[game(1,[['R',5],['T',20]]),game(2,[['R',9],['T',12]])];
 const r=study({A:games},indexInjuries([injury('R',1)]));assert.equal(r.events.length,0);assert.equal(r.rejected.prior_out_but_offensive_participation,1);
});
test('explicit late and malformed report timestamps not accepted',()=>{
 const games=[game(1,[['T',12]]),game(2,[['R',9],['T',8]])];
 for(const date_modified of ['2026-10-02T20:00:00Z','2026-10-02','bad']){
  const r=study({A:games},indexInjuries([{...injury('R',1),date_modified}]));assert.equal(r.events.length,0);
 }
});
test('no injury diagnosis or non-injury absence cannot establish injury-out cohort',()=>{
 const games=[game(1,[['T',12]]),game(2,[['R',9],['T',8]])];
 for(const cause of ['','Rest','Personal'])assert.equal(study({A:games},indexInjuries([injury('R',1,'Out','Limited',cause)])).events.length,0);
});
test('multiple prior out reports shift baseline before the absence span; future appearances never used',()=>{
 const games=[game(1,[['R',20],['T',4]]),game(2,[['R',18],['T',8]]),game(3,[['T',24]]),game(4,[['T',25]]),game(5,[['R',16],['T',15]]),game(6,[['R',40],['T',1]])];
 const e=study({A:games},indexInjuries([injury('R',3),injury('R',4)])).events[0];
 assert.equal(e.consecutiveOutReports,2);assert.equal(e.preAbsence.values.carries,19);assert.equal(e.replacement.preAbsence.values.carries,6);assert.equal(e.preAbsence.rows.at(-1).week,2);
});
test('missing replacement on return stays unknown, never a zero carry count',()=>{
 const games=[game(1,[['T',10]]),game(2,[['R',20]])];
 const e=study({A:games},indexInjuries([injury('R',1)])).events[0];assert.equal(e.replacement.target,null);assert.equal(e.replacement.changeFromAbsence.carries,null);assert.equal(e.replacement.activeOnReturn,false);
});
test('missing stats invalidate denominator and unmatched snap rows are unknown',()=>{
 const x=game(1,[['T',10]],null,[{gsis_id:'T',team:'A',position:'RB',offense_snaps:20},{gsis_id:'U',team:'A',position:'RB',offense_snaps:5}]);assert.equal(x.shareCoverage,'recorded_stat_rows_only');assert.equal(x.players.U.carries,undefined);
 const y=game(2,[],[{gsis_id:'R',team:'A',position:'RB',stats:{rush_attempts:null}}]);assert.equal(y.totals.carries,null);assert.equal(leader(y),null);
 assert.equal(baseline([x], 'T').values.carries,null);
});
test('ties do not determine replacement; multiple returns marked not duplicated as team game',()=>{
 const games=[game(1,[['T',10],['U',10]]),game(2,[['R',10],['S',11],['T',6]])];
 const r=study({A:games},indexInjuries([injury('R',1),injury('S',1)]));assert.equal(r.events.length,2);assert.ok(r.events.every(e=>e.multipleReturns&&e.replacement===null));assert.equal(summarize(r).all.all.teamGames,1);
});
