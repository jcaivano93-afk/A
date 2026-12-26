'use strict';
// Research metadata only. Never converts unverified statistics into model inputs.
const KINDS=new Set(['checkpoint','correction','recovered','source','postgame']);
const REF_FIELDS=['parent','parentDigest','parents','prior','supersedes'];
function normalizeResearch(rows){
 const hashes=new Set(rows.map(r=>r.sha256));
 return rows.map(r=>{
  const b=r.record;
  const refs=new Set();
  for(const field of REF_FIELDS){
   if(b[field]===undefined) continue;
   for(const m of JSON.stringify(b[field]).matchAll(/[a-f0-9]{64}/g)) if(m[0]!==r.sha256) refs.add(m[0]);
  }
  const linked=[...refs].filter(h=>hashes.has(h));
  const unresolved=[...refs].filter(h=>!hashes.has(h));
  const holds=['statistical_certification_required','pregame_source_timing_unverified'];
  if(b.schemaVersion!==1&&b.schemaVersion!=='1') holds.push('unsupported_schema');
  if(!KINDS.has(b.kind)) holds.push('unknown_kind');
  if(b.kind==='correction'&&(!linked.length||unresolved.length)) holds.push('correction_lineage_unresolved');
  if(b.kind==='postgame') holds.push('postgame_only');
  return {sha256:r.sha256,storedAt:r.storedAt,kind:KINDS.has(b.kind)?b.kind:null,linked,unresolved,holds,productionEligible:false,record:b};
 });
}
module.exports={normalizeResearch};
