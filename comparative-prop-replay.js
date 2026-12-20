'use strict';
// Isolated, retrospective replay; never calls freeze/grade automation or deployment.
const fs=require('node:fs'), path=require('node:path');
const H=require('./historical-replay-current-scope');
const R=require('./comparative-prop-ranking');
const {ACTIVE_RESEARCH_PROPS_BY_POS}=require('./prop-catalog');
function week15Game(g) {
  if(Number(g.week)!==15) return false;
  const day=String(g.gameday||g.game_date||g.kickoff_iso||'').slice(0,10);
  const teams=[g.away_team,g.home_team].sort().join('-');
  return (day==='2026-12-17'&&['LAC-SF'].includes(teams)) ||
    (day==='2026-12-19'&&['PHI-SEA','BUF-CHI'].includes(teams));
}
function writeExclusive(file,obj) {
  const data=JSON.stringify(obj,null,2)+'\n';
  fs.writeFileSync(file,data,{flag:'wx'}); return R.digest(data);
}
function run() {
  const {STATE,targetContextForGame,statsByGame,indexes,sourceVintage}=H.initializeHistoricalState();
  const games=Object.values(STATE.SCHEDULE_BY_GAME).filter(g=>Number(g.week)>=1&&(Number(g.week)<=14||week15Game(g)));
  const completed=games.filter(H.completed).sort((a,b)=>Date.parse(a.kickoff_iso)-Date.parse(b.kickoff_iso)||String(a.game_id).localeCompare(String(b.game_id)));
  if(!completed.length) throw Error('No completed target games');
  const out=path.join(__dirname,'comparative-replay');
  fs.mkdirSync(out,{recursive:true});
  const ledgers=path.join(out,'pregame'), grades=path.join(out,'grades');
  fs.mkdirSync(ledgers); fs.mkdirSync(grades); // never overwrite old run
  const matches=[], manifest=[];
  for(const [i,game] of completed.entries()) {
    let ledger, sha;
    const name=String(game.game_id).replace(/[^a-zA-Z0-9_-]/g,'_')+'.json';
    const file=path.join(ledgers,name);
    const result=H.replayGame({game,STATE,targetContextForGame,statsByGame,indexes,researchHook:ctx=>{
      ledger=R.buildLedger(ctx,H.actualValueForProp);
      sha=writeExclusive(file,ledger); // on disk before outcome access
    }});
    if(!ledger||R.digest(fs.readFileSync(file,'utf8'))!==sha) throw Error('Frozen selection verification failed: '+game.game_id);
    const graded=R.gradeLedger(ledger,result.candidates);
    const gradeSha=writeExclusive(path.join(grades,name),{gameId:game.game_id,pregameDigest:sha,grades:graded});
    matches.push({ledger,grades:graded});
    manifest.push({gameId:game.game_id,week:game.week,matchup:ledger.matchup,pregameFile:name,pregameSha256:sha,gradeSha256:gradeSha,candidates:ledger.rows.length,holds:result.holds});
    if((i+1)%10===0||i+1===completed.length) console.log('COMPARATIVE_REPLAY_PROGRESS '+JSON.stringify({completed:i+1,total:completed.length}));
  }
  const cohorts={weeks1to10:matches.filter(m=>m.ledger.week<=10),weeks11to14RestrictedHistory:matches.filter(m=>m.ledger.week>=11&&m.ledger.week<=14),week15Development:matches.filter(m=>m.ledger.week===15)};
  const summary={schemaVersion:1,version:'comparative-prop-v1',modelVersion:process.env.GITHUB_SHA||null,
    status:'retrospective_pre_outcome_reconstruction_not_contemporaneous_blind',sourceVintage,thresholdStatus:'reference_only_not_sportsbook',
    config:R.CONFIG,activeMarkets:ACTIVE_RESEARCH_PROPS_BY_POS,expectedScope:{weeks1to14:208,week15:3},observedScope:{scheduled:games.length,completed:matches.length,
      weeks1to14:matches.filter(m=>m.ledger.week<=14).length,week15:cohorts.week15Development.length,
      gamesWithCandidates:matches.filter(m=>m.ledger.rows.length>0).length,gamesWithTen:matches.filter(m=>m.ledger.rows.length>=10).length,
      incomplete:games.filter(g=>!H.completed(g)).map(g=>g.game_id)},
    cohorts:Object.fromEntries(Object.entries(cohorts).map(([k,m])=>[k,R.report(m)])),
    all:R.report(matches),byWeek:Object.fromEntries([...new Set(matches.map(m=>m.ledger.week))].map(w=>[w,R.report(matches.filter(m=>m.ledger.week===w))])),
    byGame:matches.map(m=>({gameId:m.ledger.gameId,week:m.ledger.week,matchup:m.ledger.matchup,report:R.report([m])})),
    manifest,limitations:['Prior outcomes were inspected during development. No untouched holdout or calibrated probabilities.',
      'Original candidate side and reference threshold fixed. Comparison is ranking-only, within stricter pregame betting-universe input cutoff.',
      'Existing active yardage/reception candidate scope is retained; other markets are not tested.',
      'All methods use identical pools; fewer than ten are not padded. Missing feature supplies no adjustment and is reported as missing, not neutral evidence.',
      'Historical sources are retrospective and use existing source identity/availability gates; not independent re-verification of every historical player.',
      'Same-week history excluded; weeks 11–14 capped at week 10. No verified historical odds or ROI.',
      'Opponent comparison based on same-position comparable opportunity, not proof of individual coverage assignment.',
      'Random scores are fixed hash permutations across 20 seeds. No game or candidate independence assumption.']};
  writeExclusive(path.join(out,'report.json'),summary);
  console.log('COMPARATIVE_REPLAY_COVERAGE '+JSON.stringify(summary.observedScope));
  for(const [k,cohort] of Object.entries({...summary.cohorts,all:summary.all})) {
    const rows=Object.fromEntries(['baseline',...R.FEATURES,'combined'].map(name=>[name,Object.fromEntries(R.TOPS.map(t=>[t,cohort.methods[name][t]]))]));
    console.log('COMPARATIVE_REPLAY_RESULTS '+JSON.stringify({cohort:k,coverage:cohort.coverage,rows,random:cohort.random}));
  }
  if(process.env.GITHUB_STEP_SUMMARY){
    const lines=['# Comparative retrospective replay','',JSON.stringify(summary.observedScope),'','| Cohort | Method | Top | Selected | Hits | Misses | Pushes | Missing | Hit rate |','|---|---|---:|---:|---:|---:|---:|---:|---:|'];
    for(const [k,c] of Object.entries(summary.cohorts))for(const m of ['baseline',...R.FEATURES,'combined'])for(const t of R.TOPS){
      const r=c.methods[m][t];lines.push(`| ${k} | ${m} | ${t} | ${r.selected} | ${r.hits} | ${r.misses} | ${r.pushes} | ${r.missing} | ${r.hitRate==null?'—':(r.hitRate*100).toFixed(1)+'%'} |`);
    }
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
  }
}
if(require.main===module)run();
module.exports={week15Game};
