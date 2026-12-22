'use strict';
// Isolated research scorer. Inputs require upstream as-of verification.
const {rankCandidates}=require('../../candidate-ranking');
const finite=Number.isFinite;
const share=v=>finite(v)&&v>=0&&v<=1;
const count=v=>Number.isSafeInteger(v)&&v>=0;
const held=reason=>({status:'held',reason});
function estimates(c){
 const e=c.experimental,w=e?.workload,t=e?.team,q=e?.opponent?.quality,h=e?.historicalAttempts;
 const base=c.evidence?.[c.recommendedSide]?.recent?.wilsonLower;
 if(e?.verified!==true||w?.status!=='ok'||t?.status!=='ok'||q?.status!=='ok'||!share(base)||!share(w.earlierShare)||!share(w.recentShare)||!count(w.earlier?.teamHalfbackCarries)||!count(w.recent?.teamHalfbackCarries)||w.earlier.teamHalfbackCarries===0||w.recent.teamHalfbackCarries===0||!finite(t.fiveGameMean)||t.fiveGameMean<0||!finite(q.attemptsResidualMean)||!Array.isArray(h)||h.length!==5||!h.every(count))return held('missing_or_invalid_experimental_evidence');
 const pooled=w.earlier.teamHalfbackCarries+w.recent.teamHalfbackCarries;
 if(!count(pooled))return held('invalid_pooled_volume');
 const s=Math.max(0,Math.min(1,w.recentShare+.5*(w.recentShare-w.earlierShare)));
 const mean=h.reduce((a,b)=>a+b,0)/5;
 const sd=Math.max(1,Math.sqrt(h.reduce((a,b)=>a+(b-mean)**2,0)/4));
 const values={B:s*pooled/5,C:s*t.fiveGameMean,D:s*Math.max(0,t.fiveGameMean+.5*q.attemptsResidualMean)};
 if(!Object.values(values).every(finite)||!finite(sd))return held('invalid_estimate');
 const direction=c.recommendedSide==='over'?1:-1;
 return {status:'ok',values,scores:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,base+.1*Math.tanh(direction*(v-c.usualNumber)/sd)]))};
}
function compareMethods(candidates){
 if(!Array.isArray(candidates))return held('invalid_candidates');
 const ids=new Set();
 for(const c of candidates){
  if(!c||typeof c.candidateId!=='string'||!c.candidateId.trim()||ids.has(c.candidateId)||c.prop!=='rush_attempts'||!['over','under'].includes(c.recommendedSide)||!finite(c.usualNumber)||c.usualNumber<=0)return held('invalid_or_duplicate_candidate');
  ids.add(c.candidateId);
 }
 const baselineAll=rankCandidates(candidates).map(c=>structuredClone(c));
 const eligible=[],holds=[],results=new Map();
 for(const c of baselineAll){const r=estimates(c);if(r.status==='ok'){eligible.push(c);results.set(c.candidateId,r);}else holds.push({candidateId:c.candidateId,reason:r.reason});}
 const A=eligible.map(c=>structuredClone(c));
 const order=new Map(A.map((c,i)=>[c.candidateId,i]));
 const out={status:'ok',baselineAll,A,zero:A.map(c=>structuredClone(c)),held:holds};
 for(const k of ['B','C','D']){
  out[k]=A.map(c=>({...structuredClone(c),estimate:results.get(c.candidateId).values[k],score:results.get(c.candidateId).scores[k]})).sort((a,b)=>b.score-a.score||order.get(a.candidateId)-order.get(b.candidateId));
 }
 return out;
}
module.exports={compareMethods};
