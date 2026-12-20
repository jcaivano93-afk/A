'use strict';
// Research only. Scores are fixed ordinal signals, not probabilities.
const { createHash } = require('node:crypto');
const { rankCandidates } = require('./candidate-ranking');
const { normalizePosition } = require('./prop-catalog');
const FEATURES = ['trend', 'opponent', 'workload', 'margin'];
const SEEDS = Array.from({length:20}, (_,i) => 'gridiron-research-v1-' + (i+1));
const METHODS = ['baseline', ...FEATURES, 'combined', ...SEEDS.map((_,i) => 'random_'+(i+1))];
const TOPS = [1,3,5,10];
const CONFIG = Object.freeze({ version:1, adjustment:0.25, maxPicks:10, opponentMaxGames:5,
  comparisonTolerance:0.35, minOpponentDecisiveGames:3, randomSeeds:SEEDS,
  sidePolicy:'unchanged', thresholdPolicy:'reference_only' });
const number = x => x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x);
const mean = xs => xs.reduce((a,b)=>a+b,0)/xs.length;
const median = xs => { const s=xs.slice().sort((a,b)=>a-b); return (s[Math.floor((s.length-1)/2)]+s[Math.ceil((s.length-1)/2)])/2; };
const clamp = x => Math.max(-1, Math.min(1,x));
const digest = x => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex');
const key = c => JSON.stringify([c.playerId ?? String(c.player?.gsis_id||''), c.prop, c.referenceThreshold ?? c.usualNumber,c.recommendedSide]);
const signed = side => side === 'under' ? -1 : (side === 'over' || side === 'yes' ? 1 : null);
const workloadFields = prop => {
  if (['passing_yards','passing_tds','completions','interceptions','longest_pass'].includes(prop)) return ['attempts'];
  if (['rushing_yards','rushing_tds','longest_rush'].includes(prop)) return ['rush_attempts'];
  if (['receiving_yards','receptions','receiving_tds','longest_reception'].includes(prop)) return ['targets'];
  if (['rush_rec_yards','anytime_td'].includes(prop)) return ['rush_attempts','targets'];
  return null;
};
function opportunity(prop, stats={}) {
  const fields=workloadFields(prop); if(!fields) return null;
  const values=fields.map(k=>number(stats[k]));
  return values.every(v=>v!=null && v>=0) ? values.reduce((a,b)=>a+b,0) : null;
}
function shift(values, side) {
  if (values.length!==5 || values.some(v=>number(v)==null) || signed(side)==null) return {values,score:null};
  const a=mean(values.slice(0,2)), b=mean(values.slice(2));
  return {values,earlierMean:a,recentMean:b,score:clamp(signed(side)*(b-a)/Math.max(1,Math.abs(a),Math.abs(b)))};
}
function margin(values, line, side) {
  if (values.length!==5 || values.some(v=>number(v)==null) || number(line)==null || signed(side)==null) return {values,score:null};
  const center=median(values), mad=median(values.map(v=>Math.abs(v-center)));
  return {values,median:center,mad,score:clamp(signed(side)*(center-line)/Math.max(1,mad,Math.abs(line)*0.1))};
}
function validateInput(ctx) {
  const ids=ctx.cutoff?.eligibleGameIds;
  if (!Array.isArray(ids) || new Set(ids.map(String)).size!==ids.length || ids.map(String).includes(String(ctx.gameId))) throw Error('Invalid eligible history IDs');
  const allowed=new Set(ids.map(String));
  for(const [id,g] of Object.entries(ctx.scheduleByGame)) {
    if (!allowed.has(id) || Number(g.week)>=ctx.week || !(Date.parse(g.kickoff_iso)<Date.parse(ctx.kickoff))
        || g.home_score==null || g.away_score==null) throw Error('Ineligible historical game '+id);
  }
  for(const source of [ctx.statsByGame,ctx.pbpByGame,ctx.snapsByGame]) for(const [id,rows] of Object.entries(source||{})) {
    if(!allowed.has(id) || !ctx.scheduleByGame[id] || rows.some(r=>String(r.game_id)!==id)) throw Error('Ineligible or mislinked historical rows '+id);
  }
  for(const player of Object.values(ctx.studyPlayers)) for(const g of player.fullGames||[]) {
    if(!allowed.has(String(g.game_id))) throw Error('Future or target appearance in study '+g.game_id);
  }
}
function opponentEvidence(candidate, ctx, workload, actualValue) {
  const opp=candidate.team===ctx.homeTeam?ctx.awayTeam:candidate.team===ctx.awayTeam?ctx.homeTeam:null;
  const games=Object.entries(ctx.scheduleByGame).filter(([,g])=>g.home_team===opp||g.away_team===opp)
    .sort((a,b)=>Date.parse(b[1].kickoff_iso)-Date.parse(a[1].kickoff_iso)||a[0].localeCompare(b[0])).slice(0,5);
  const observations=[];
  if (!opp || workload==null || workload<=0) return {opponent:opp,workload,observations,score:null,reason:'missing_comparable_workload'};
  for (const [id,g] of games) {
    const offense=g.home_team===opp?g.away_team:g.home_team;
    const rows=(ctx.statsByGame[id]||[]).filter(r=>r.team===offense&&normalizePosition(r.position)===normalizePosition(candidate.position)&&r.gsis_id);
    const duplicates=new Set(rows.filter((r,i)=>rows.findIndex(x=>String(x.gsis_id)===String(r.gsis_id))!==i).map(r=>String(r.gsis_id)));
    // Choose on workload alone, before checking the market result: no cherry-picking by yardage.
    const options=rows.filter(r=>!duplicates.has(String(r.gsis_id))).map(r=>({r,w:(ctx.opportunityFor||opportunity)(candidate.prop,r.stats,{gameId:id,playerId:String(r.gsis_id),position:r.position})}))
      .filter(x=>x.w!=null&&x.w>0&&Math.abs(x.w-workload)<=Math.max(1,workload*CONFIG.comparisonTolerance))
      .sort((a,b)=>Math.abs(a.w-workload)-Math.abs(b.w-workload)||String(a.r.gsis_id).localeCompare(String(b.r.gsis_id)));
    const pick=options[0];
    if (!pick) {observations.push({gameId:id,offense,status:'no_comparable'});continue;}
    const value=number(actualValue({prop:candidate.prop,playerId:String(pick.r.gsis_id),statRow:pick.r,pbpRows:ctx.pbpByGame[id]||[]}));
    const status=value==null?'missing':value===candidate.referenceThreshold?'push':signed(candidate.recommendedSide)*(value-candidate.referenceThreshold)>0?'hit':'miss';
    observations.push({gameId:id,offense,playerId:String(pick.r.gsis_id),player:pick.r.player_display_name||pick.r.player_name||null,workload:pick.w,value,status});
  }
  const hits=observations.filter(x=>x.status==='hit').length, misses=observations.filter(x=>x.status==='miss').length;
  return {opponent:opp,workload,observations,hits,misses,n:hits+misses,score:hits+misses>=CONFIG.minOpponentDecisiveGames?(hits-misses)/(hits+misses):null};
}
function buildLedger(ctx, actualValue) {
  validateInput(ctx);
  const sanitized=ctx.candidates.map(c=>({playerId:String(c.player?.gsis_id||''),player:c.player?.full_name||c.player?.name||String(c.player?.gsis_id||''),
    team:c.player?.team,position:c.player?.position,prop:c.prop,marketType:c.marketType||'over_under',referenceThreshold:c.usualNumber,
    recommendedSide:c.recommendedSide,evidence:c.evidence,last5:(c.last5||[]).map(number),n:c.n,projection:c.projection}));
  if(sanitized.some(c=>!c.playerId||number(c.referenceThreshold)==null||signed(c.recommendedSide)==null)) throw Error('Invalid candidate');
  if(new Set(sanitized.map(key)).size!==sanitized.length) throw Error('Duplicate candidate');
  const baseline=rankCandidates(sanitized);
  const rows=baseline.map((c,i)=>{
    const player=ctx.studyPlayers[c.playerId];
    const games=(player?.fullGames||[]).slice(-5);
    const workload=games.map(g=>(ctx.opportunityFor||opportunity)(c.prop,g.stats,{gameId:g.game_id,playerId:c.playerId,position:c.position}));
    const w=workload.length===5&&workload.every(v=>v!=null)?median(workload):null;
    const features={trend:shift(c.last5,c.recommendedSide),
      workload:{...shift(workload,c.recommendedSide),fields:(ctx.opportunityFields||workloadFields)(c.prop),gameIds:games.map(g=>g.game_id),roleChange:player?.roleChange||null,
        recentSnapShare:player?.tendencies?.[c.prop]?.recentSnapShare??null,earlierSnapShare:player?.tendencies?.[c.prop]?.earlierSnapShare??null},
      margin:margin(c.last5,c.referenceThreshold,c.recommendedSide),
      opponent:opponentEvidence(c,ctx,w,actualValue)};
    return {...c,key:key(c),baselineRank:i+1,features};
  });
  const selections={baseline:rows.slice(0,10).map(c=>c.key)};
  const base=c=>rows.length>1?1-(c.baselineRank-1)/(rows.length-1):1;
  for(const name of [...FEATURES,'combined']) {
    const score=c=>base(c)+CONFIG.adjustment*(name==='combined'?FEATURES.reduce((sum,f)=>sum+(c.features[f].score??0),0)/FEATURES.length:c.features[name].score??0);
    selections[name]=rows.slice().sort((a,b)=>score(b)-score(a)||a.baselineRank-b.baselineRank).slice(0,10).map(c=>c.key);
  }
  SEEDS.forEach((seed,i)=>{selections['random_'+(i+1)]=rows.slice().sort((a,b)=>digest([seed,ctx.gameId,a.key]).localeCompare(digest([seed,ctx.gameId,b.key]))).slice(0,10).map(c=>c.key);});
  return {gameId:ctx.gameId,week:ctx.week,kickoff:ctx.kickoff,matchup:ctx.awayTeam+' @ '+ctx.homeTeam,cutoff:ctx.cutoff,
    sourceAsOfKickoff:false,config:CONFIG,rows,selections};
}
function gradeLedger(ledger, records) {
  const byKey=new Map(records.map(r=>[key(r),r]));
  if(byKey.size!==records.length||byKey.size!==ledger.rows.length||ledger.rows.some(c=>!byKey.has(c.key))) throw Error('Graded pool differs from frozen pool');
  if(ledger.rows.some(c=>byKey.get(c.key).candidateRank!==c.baselineRank)) throw Error('Baseline ranking differs from frozen baseline');
  return ledger.rows.map(c=>({key:c.key,actual:byKey.get(c.key).actual,status:byKey.get(c.key).outcomes.model_recommended.status}));
}
function summarize(matches, method, top) {
  const tally={games:0,selected:0,hits:0,misses:0,pushes:0,missing:0,invalid:0};
  for(const {ledger,grades} of matches) {
    const selected=ledger.selections[method].slice(0,top);
    if(selected.length) tally.games++;
    const map=new Map(grades.map(r=>[r.key,r.status]));
    for(const k of selected) {tally.selected++;const s=map.get(k);tally[({hit:'hits',miss:'misses',push:'pushes',missing_actual:'missing'})[s]||'invalid']++;}
  }
  return {...tally,graded:tally.hits+tally.misses,hitRate:tally.hits+tally.misses?tally.hits/(tally.hits+tally.misses):null};
}
function paired(matches, method, top) {
  let games=0,delta=0,better=0,worse=0,tied=0;
  for(const m of matches){
    const a=summarize([m],method,top),b=summarize([m],'baseline',top);
    // Same number of decisive selections only; flag all other games separately.
    if(!a.graded||a.graded!==b.graded)continue;
    const d=a.hits-b.hits; games++;delta+=d;if(d>0)better++;else if(d<0)worse++;else tied++;
  }
  return {games,excludedGames:matches.length-games,hitDelta:delta,better,worse,tied};
}
function report(matches) {
  const coverage=Object.fromEntries(FEATURES.map(f=>[f,{known:matches.reduce((n,m)=>n+m.ledger.rows.filter(r=>r.features[f].score!=null).length,0),
    candidates:matches.reduce((n,m)=>n+m.ledger.rows.length,0)}]));
  const methods=Object.fromEntries(METHODS.map(method=>[method,Object.fromEntries(TOPS.map(top=>[top,{...summarize(matches,method,top),paired:paired(matches,method,top)}]))]));
  const random=Object.fromEntries(TOPS.map(top=>{const values=SEEDS.map((_,i)=>methods['random_'+(i+1)][top].hitRate).filter(v=>v!=null);
    return [top,{seeds:values.length,meanHitRate:values.length?mean(values):null,minHitRate:values.length?Math.min(...values):null,maxHitRate:values.length?Math.max(...values):null}]}));
  return {games:matches.length,coverage,methods,random};
}
module.exports={CONFIG,FEATURES,METHODS,TOPS,digest,key,opportunity,shift,margin,validateInput,buildLedger,gradeLedger,report};
