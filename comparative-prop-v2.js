'use strict';
// Experimental expanded source-validated reference markets; no production pick changes.
const R=require('./comparative-prop-ranking');
const {sideEvidence,rankCandidates}=require('./candidate-ranking');
const {normalizePosition,COUNT_PROPS}=require('./prop-catalog');
const MARKET_SCOPE=Object.freeze({
 QB:['passing_yards','passing_tds','completions','attempts','interceptions','longest_pass','rushing_yards','rush_attempts','longest_rush','pass_rush_yards','rushing_tds','anytime_td'],
 RB:['rushing_yards','rush_attempts','longest_rush','receiving_yards','receptions','longest_reception','rush_rec_yards','rushing_tds','receiving_tds','anytime_td'],
 FB:['rushing_yards','rush_attempts','longest_rush','receiving_yards','receptions','longest_reception','rush_rec_yards','rushing_tds','receiving_tds','anytime_td'],
 WR:['receiving_yards','receptions','longest_reception','receiving_tds','anytime_td'],
 TE:['receiving_yards','receptions','longest_reception','receiving_tds','anytime_td'],
 DL:['sacks'],LB:['sacks'],DB:['sacks'],K:['fg_made']
});
const POLICIES=['original_tie_over','season_tie','season_tie_abstain','recent_abstain','season_abstain_opponent_support'];
const TOPS=[1,3,5,10];
const num=x=>x==null||x===''||!Number.isFinite(Number(x))?null:Number(x);
const median=xs=>{const s=xs.slice().sort((a,b)=>a-b);return(s[Math.floor((s.length-1)/2)]+s[Math.ceil((s.length-1)/2)])/2;};
const sumKnown=xs=>xs.every(v=>v!=null&&v>=0)?xs.reduce((s,v)=>s+v,0):null;
const isLongest=prop=>['longest_reception','longest_pass','longest_rush'].includes(prop);
const fields=prop=>({attempts:['offensive_snaps'],rush_attempts:['offensive_snaps'],sacks:['defensive_snaps'],fg_made:['fg_attempts'],pass_rush_yards:['attempts','rush_attempts'],anytime_td:['position_specific_carries_targets']})[prop]||null;
function opportunityFor(ctx,prop,stats={},meta={}){
  if(prop==='fg_made')return num(stats.fg_attempts);
  if(prop==='pass_rush_yards')return sumKnown([num(stats.attempts),num(stats.rush_attempts)]);
  if(prop==='anytime_td'){
    if(meta.position==='QB')return num(stats.rush_attempts);
    if(['WR','TE'].includes(meta.position))return num(stats.targets);
    return sumKnown([num(stats.rush_attempts),num(stats.targets)]);
  }
  if(['attempts','rush_attempts','sacks'].includes(prop)){
    const rs=(ctx.snapsByGame?.[meta.gameId]||[]).filter(r=>String(r.gsis_id||r.player_id||'')===String(meta.playerId));
    if(rs.length!==1)return null;
    return num(prop==='sacks'?rs[0].defense_snaps??rs[0].def_snaps:rs[0].offense_snaps??rs[0].offensive_snaps);
  }
  return R.opportunity(prop,stats);
}
function verifiedActual(actualValue,input){
  const {prop,statRow,pbpRows}=input;
  if(!statRow || (isLongest(prop)&&!pbpRows?.length))return null;
  if(prop==='pass_rush_yards'){
    const a=num(statRow.stats?.passing_yards),b=num(statRow.stats?.rushing_yards);
    return a==null||b==null?null:a+b;
  }
  return num(actualValue(input));
}
function indexRows(ctx){
  const byGame=new Map();
  for(const [game,rows] of Object.entries(ctx.statsByGame)){
    const map=new Map();
    for(const r of rows){const id=String(r.gsis_id||'');if(!id)continue;map.set(id,map.has(id)?null:r);}
    byGame.set(game,map);
  }
  return byGame;
}
function generateCandidates(ctx,actualValue){
  R.validateInput(ctx);
  const index=indexRows(ctx), result=[], ids=new Map();
  for(const p of ctx.eligiblePlayers) ids.set(String(p.gsis_id),(ids.get(String(p.gsis_id))||0)+1);
  for(const p of ctx.eligiblePlayers){
    const id=String(p.gsis_id||''),pos=normalizePosition(p.position);
    if(!id||ids.get(id)!==1||!p.playerAudit||p.playerAudit.reviewRequired||p.playerAudit.hardOut||
      p.injury?.status!=='available'||![ctx.homeTeam,ctx.awayTeam].includes(p.team))continue;
    const player=ctx.studyPlayers[id], games=player?.fullGames||[];
    if(!MARKET_SCOPE[pos]||games.length<4)continue;
    if(new Set(games.map(g=>String(g.game_id))).size!==games.length)continue;
    for(const prop of MARKET_SCOPE[pos]){
      const observations=games.map(g=>{
        const statRow=index.get(String(g.game_id))?.get(id);
        if(!statRow||normalizePosition(statRow.position)!==pos)return null;
        const pbpRows=ctx.pbpByGame[g.game_id]||[];
        if(isLongest(prop)&&!pbpRows.length)return null;
        return verifiedActual(actualValue,{prop,playerId:id,statRow,pbpRows});
      });
      const last5=observations.slice(-5),known=last5.filter(v=>v!=null);
      if(known.length<4)continue;
      const opps=games.slice(-5).map(g=>opportunityFor(ctx,prop,g.stats,{gameId:g.game_id,playerId:id,position:pos}));
      if(opps.filter(v=>v!=null&&v>0).length<2)continue;
      // Do not emit trivial no-sack or scorer candidates from all-zero production.
      if(['sacks','anytime_td'].includes(prop)&&!known.some(v=>v>0))continue;
      const med=median(known),usualNumber=prop==='anytime_td'?0.5:med===0&&COUNT_PROPS.has(prop)?0.5:Math.ceil(med*2)/2;
      if(!(usualNumber>0))continue;
      const evidence={over:{recent:sideEvidence(last5,usualNumber,'over'),season:sideEvidence(observations,usualNumber,'over')},
        under:{recent:sideEvidence(last5,usualNumber,'under'),season:sideEvidence(observations,usualNumber,'under')},rankingPolicy:'expanded_verified_reference_v2'};
      const recommendedSide=prop==='anytime_td'?'over':evidence.over.recent.hits>=evidence.under.recent.hits?'over':'under';
      result.push({player:p,prop,usualNumber,marketType:prop==='anytime_td'?'scorer_yes_only':'over_under',recommendedSide,last5,n:observations.filter(v=>v!=null).length,
        evidence,projection:null});
    }
  }
  return rankCandidates(result);
}
function policySide(row,method){
  const e=row.evidence;
  const over=e.over.recent.hits,under=e.under.recent.hits,seasonOver=e.over.season.hits,seasonUnder=e.under.season.hits;
  let side=over>=under?'over':'under';
  if(method!=='original_tie_over'&&over===under){
    if(method==='recent_abstain')return null;
    if(seasonOver!==seasonUnder)side=seasonOver>seasonUnder?'over':'under';
    else if(method!=='season_tie')return null;
  }
  // Scorer only: abstain instead of treating no TD as a sportsbook under.
  if(row.marketType==='scorer_yes_only'){
    if(method==='original_tie_over')side='over';
    else if(side==='under')return null;
  }
  if(method==='season_abstain_opponent_support'){
    const score=row.features.opponent.score;
    if(score==null||score*(side===row.recommendedSide?1:-1)<=0)return null;
  }
  return side;
}
function buildLedger(ctx,actualValue){
  const ledger=R.buildLedger({...ctx,opportunityFor:(p,s,m)=>opportunityFor(ctx,p,s,m),
    opportunityFields:p=>fields(p)||(['passing_yards','passing_tds','completions','interceptions','longest_pass'].includes(p)?['attempts']:['rushing_yards','rushing_tds','longest_rush'].includes(p)?['rush_attempts']:['receiving_yards','receptions','receiving_tds','longest_reception'].includes(p)?['targets']:p==='rush_rec_yards'?['rush_attempts','targets']:null)},input=>verifiedActual(actualValue,input));
  // Record all policy choices before results are seen. Original pool and side stay intact.
  ledger.researchVersion=2;
  ledger.policySelections=Object.fromEntries(POLICIES.map(method=>{
    const chosen=ledger.rows.map(r=>({...r,policySide:policySide(r,method)})).filter(r=>r.policySide);
    const ranked=rankCandidates(chosen.map(r=>({...r,recommendedSide:r.policySide})));
    return [method,ranked.map(r=>({key:r.key,side:r.policySide}))];
  }));
  return ledger;
}
function grade(actual,line,side){
  if(num(actual)==null)return 'missing_actual';
  if(actual===line)return 'push';
  return (side==='over'?actual>line:actual<line)?'hit':'miss';
}
function tally(rows){
  const result={selected:rows.length,hits:0,misses:0,pushes:0,missing:0};
  for(const r of rows)result[({hit:'hits',miss:'misses',push:'pushes',missing_actual:'missing'})[r.status]]++;
  result.graded=result.hits+result.misses;result.hitRate=result.graded?result.hits/result.graded:null;return result;
}
function gradePolicies(ledger,originalGrades){
  const rows=new Map(ledger.rows.map(c=>[c.key,c])),actuals=new Map(originalGrades.map(g=>[g.key,g.actual]));
  return Object.fromEntries(POLICIES.map(method=>[method,ledger.policySelections[method].map(p=>{
    if(!rows.has(p.key)||!actuals.has(p.key))throw Error('Missing sealed candidate');
    const r=rows.get(p.key),actual=actuals.get(p.key);
    return {...p,actual,status:grade(actual,r.referenceThreshold,p.side),baselineStatus:grade(actual,r.referenceThreshold,r.recommendedSide)};
  })]));
}
function summarize(matches){
  const methods={};
  for(const m of POLICIES){
    methods[m]={};
    for(const k of [...TOPS,'all']){
      const rows=matches.flatMap(x=>k==='all'?x.policies[m]:x.policies[m].slice(0,k));
      methods[m][k]={...tally(rows),sameIdentityOriginal:tally(rows.map(r=>({...r,status:r.baselineStatus}))),
        games:matches.filter(x=>x.policies[m].length).length,flipped:rows.filter(r=>r.side!==JSON.parse(r.key)[3]).length};
    }
  }
  const byMarket={},opponent={},examples={};
  for(const x of matches){
    const byKey=new Map(x.grades.map(g=>[g.key,g]));
    for(const r of x.ledger.rows){
      const g=byKey.get(r.key), market=[r.position,r.prop,r.recommendedSide].join('|'),score=r.features.opponent.score;
      const bucket=score==null?'missing':score>0?'supports':score<0?'contradicts':'neutral';
      (byMarket[market]||=[]).push(g);(opponent[market+'|'+bucket]||=[]).push(g);
      // Retain examples of apparently strong opponent evidence, both wins and losses, for human review.
      if(score===1&&['hit','miss'].includes(g.status)){
        const k=market+'|'+g.status;
        (examples[k]||=[]).push({gameId:x.ledger.gameId,player:r.player,line:r.referenceThreshold,side:r.recommendedSide,last5:r.last5,actual:g.actual,opponent:r.features.opponent});
      }
    }
  }
  return {games:matches.length,candidates:matches.reduce((n,x)=>n+x.ledger.rows.length,0),methods,
    byMarket:Object.fromEntries(Object.entries(byMarket).map(([k,v])=>[k,tally(v)])),
    opponentByMarket:Object.fromEntries(Object.entries(opponent).map(([k,v])=>[k,tally(v)])),
    strongEvidenceExamples:Object.fromEntries(Object.entries(examples).map(([k,v])=>[k,{total:v.length,examples:v.slice(0,5)}]))};
}
module.exports={verifiedActual,MARKET_SCOPE,POLICIES,generateCandidates,opportunityFor,policySide,buildLedger,gradePolicies,summarize,grade};
