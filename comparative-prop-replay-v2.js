'use strict';
const fs=require('node:fs'),path=require('node:path');
const H=require('./historical-replay-current-scope'),R=require('./comparative-prop-ranking'),V=require('./comparative-prop-v2');
const {week15Game}=require('./comparative-prop-replay');
const saturday=[{away:'SEA',home:'PHI',awayScore:25,homeScore:17},{away:'CHI',home:'BUF',awayScore:28,homeScore:34}];
function coverage(STATE,statsByGame){
  return saturday.map(s=>{
    const g=Object.values(STATE.SCHEDULE_BY_GAME).find(g=>Number(g.week)===15&&g.away_team===s.away&&g.home_team===s.home);
    const id=g?.game_id,stats=statsByGame[id]||[],pbp=STATE.PBP_BY_GAME[id]||[],snaps=STATE.SNAPS_BY_GAME[id]||[];
    const teams=[s.away,s.home],statsCoverage=teams.every(t=>stats.some(r=>r.team===t)),
      snapCoverage=teams.every(t=>snaps.some(r=>r.team===t)),scoreMatches=H.completed(g)&&Number(g.home_score)===s.homeScore&&Number(g.away_score)===s.awayScore;
    return {gameId:id||null,matchup:s.away+' @ '+s.home,score:g?[g.away_score,g.home_score]:null,
      stats:stats.length,pbp:pbp.length,snaps:snaps.length,statsCoverage,snapCoverage,scoreMatches,
      ready:scoreMatches&&statsCoverage&&snapCoverage&&pbp.length>0};
  });
}
function write(file,obj){const data=JSON.stringify(obj,null,2)+'\n';fs.writeFileSync(file,data,{flag:'wx'});return R.digest(data);}
function run(){
  const {STATE,targetContextForGame,statsByGame,indexes,sourceVintage}=H.initializeHistoricalState();
  const saturdayCoverage=coverage(STATE,statsByGame);
  const games=Object.values(STATE.SCHEDULE_BY_GAME).filter(g=>Number(g.week)>=1&&(Number(g.week)<=14||week15Game(g)));
  const completed=games.filter(g=>H.completed(g)&&!saturdayCoverage.some(s=>s.gameId===g.game_id&&!s.ready))
    .sort((a,b)=>Date.parse(a.kickoff_iso)-Date.parse(b.kickoff_iso)||String(a.game_id).localeCompare(String(b.game_id)));
  console.log('V2_SATURDAY_COVERAGE '+JSON.stringify(saturdayCoverage));
  const out=path.join(__dirname,'comparative-replay-v2');
  fs.mkdirSync(out);fs.mkdirSync(path.join(out,'pregame'));fs.mkdirSync(path.join(out,'grades'));
  const matches=[],manifest=[];
  for(const [i,game] of completed.entries()){
    const name=String(game.game_id).replace(/[^a-zA-Z0-9_-]/g,'_')+'.json',file=path.join(out,'pregame',name);
    let ledger,sha;
    const result=H.replayGame({game,STATE,targetContextForGame,statsByGame,indexes,
      researchCandidateBuilder:ctx=>V.generateCandidates(ctx,H.actualValueForProp),
      researchHook:ctx=>{ledger=V.buildLedger(ctx,H.actualValueForProp);sha=write(file,ledger);}});
    if(!ledger||R.digest(fs.readFileSync(file,'utf8'))!==sha)throw Error('Frozen selection digest mismatch');
    const grades=R.gradeLedger(ledger,result.candidates),policies=V.gradePolicies(ledger,grades);
    const gradeSha=write(path.join(out,'grades',name),{gameId:game.game_id,pregameDigest:sha,grades,policies});
    matches.push({ledger,grades,policies});
    manifest.push({gameId:game.game_id,week:game.week,matchup:ledger.matchup,pregameFile:name,pregameSha256:sha,gradeSha256:gradeSha,candidates:ledger.rows.length,holds:result.holds});
    if((i+1)%10===0||i+1===completed.length)console.log('V2_PROGRESS '+JSON.stringify({done:i+1,total:completed.length}));
  }
  const cohorts={weeks1to10:matches.filter(m=>m.ledger.week<=10),weeks11to14RestrictedHistory:matches.filter(m=>m.ledger.week>=11&&m.ledger.week<=14),week15Development:matches.filter(m=>m.ledger.week===15),all:matches};
  const report={schemaVersion:2,modelVersion:process.env.GITHUB_SHA||null,evidenceMode:'retrospective_reconstruction_not_contemporaneous_holdout',
    thresholdStatus:'reference_only_not_sportsbook',sourceVintage,saturdayCoverage,marketScope:V.MARKET_SCOPE,
    coverage:{completed:matches.length,scheduled:games.length,withCandidates:matches.filter(m=>m.ledger.rows.length).length,withTen:matches.filter(m=>m.ledger.rows.length>=10).length},
    cohorts:Object.fromEntries(Object.entries(cohorts).map(([k,v])=>[k,V.summarize(v)])),
    week15Games:cohorts.week15Development.map(m=>({gameId:m.ledger.gameId,matchup:m.ledger.matchup,summary:V.summarize([m])})),manifest};
  write(path.join(out,'report.json'),report);
  for(const [k,v] of Object.entries(report.cohorts))console.log('V2_RESULTS '+JSON.stringify({cohort:k,games:v.games,candidates:v.candidates,methods:v.methods}));
  console.log('V2_COVERAGE '+JSON.stringify(report.coverage));
}
if(require.main===module)run();
module.exports={coverage};
