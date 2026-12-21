'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { workloadFeature } = require('./rb01-workload');

const cutoff = '2026-12-20T18:00:00Z';
const history = (carries, totals = carries.map(() => 30)) => carries.map((n, i) => ({
  gameId: 'g'+i, team: 'AAA', playerId: 'p1',
  kickoff: new Date(Date.UTC(2026,10,1+i*7,18)).toISOString(),
  observedAt: new Date(Date.UTC(2026,10,2+i*7,18)).toISOString(),
  played: true, playerCarries: n, teamHalfbackCarries: totals[i],
  verified: true
}));
const run = rows => workloadFeature(rows,{playerId:'p1',team:'AAA',cutoff});
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-10);
test('increasing share uses ratio of sums; disjoint earlier three and latest two',()=>{
  const x=run(history([6,6,6,18,18]));
  assert.equal(x.status,'ok');
  near(x.earlierShare,.2); near(x.recentShare,.6); near(x.delta,.4);
});
test('decreasing and stable shares',()=>{
  near(run(history([18,18,18,6,6])).delta,-.4);
  near(run(history([9,9,9,9,9])).delta,0);
});
test('unequal denominators use pooled shares, not mean of ratios',()=>{
  const x=run(history([1,3,6,5,10],[10,10,30,10,30]));
  near(x.earlierShare,10/50); near(x.recentShare,15/40);
});
test('unknown denominator remains unknown',()=>{
  assert.notEqual(run(history([6,6,6,18,18],[30,30,null,30,30])).status,'ok');
});
test('explicit zero is preserved',()=>{
  const x=run(history([6,6,6,0,18]));
  assert.equal(x.status,'ok'); near(x.recentShare,.3);
});
test('zero denominator, impossible counts, negative counts and blank strings are held',()=>{
  for(const [c,t] of [[1,0],[31,30],[-1,30],['',30],[1,'']]){
    assert.notEqual(run(history([6,6,6,18,c],[30,30,30,30,t])).status,'ok');
  }
});
test('trade does not mix teams or backfill insufficient current-team history',()=>{
  const rows=history([6,6,6,18,18]); rows[0].team='BBB';
  assert.notEqual(run(rows).status,'ok');
});
test('confirmed absence is not a zero appearance',()=>{
  const rows=history([6,6,6,18,18]);
  const absent={...rows[3],gameId:'absent',kickoff:'2026-12-05T18:00:00Z',observedAt:'2026-12-06T18:00:00Z',played:false,playerCarries:null,teamHalfbackCarries:null};
  near(run([...rows,absent]).delta,.4);
});
test('unknown participation is held rather than silently skipped',()=>{
  const rows=history([6,6,6,18,18]); rows[4].played=null;
  assert.notEqual(run(rows).status,'ok');
});
test('future game and late evidence cannot alter pregame feature',()=>{
  const rows=history([6,6,6,18,18]);
  const future={...rows[4],gameId:'future',kickoff:cutoff,observedAt:'2026-12-21T18:00:00Z',playerCarries:30};
  near(run([...rows,future]).delta,.4);
  rows[4].observedAt=cutoff;
  assert.notEqual(run(rows).status,'ok');
});
test('missing source timestamp or verification is held',()=>{
  for(const patch of [{observedAt:null},{verified:false}]){
    const rows=history([6,6,6,18,18]); Object.assign(rows[4],patch);
    assert.notEqual(run(rows).status,'ok');
  }
});
test('conflicting duplicate records are held',()=>{
  const rows=history([6,6,6,18,18]);
  assert.notEqual(run([...rows,{...rows[4],playerCarries:1}]).status,'ok');
});
test('insufficient history is held and inputs are not mutated',()=>{
  const rows=history([6,6,6,18,18]); const before=JSON.stringify(rows);
  run(rows); assert.equal(JSON.stringify(rows),before);
  assert.notEqual(run(rows.slice(1)).status,'ok');
});
