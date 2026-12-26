'use strict';
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
// Offline, server-side only. Export via authorized private SQL connection.
const EXPORT_SQL="SELECT sha256, body, bytes, stored_at FROM research_private.ledger ORDER BY sha256";
function restoreResearch(rows){
 if(!Array.isArray(rows)) throw new Error('Expected ledger array');
 const seen=new Set();
 return rows.map(row=>{
  if(!row || typeof row.body!=='string' || !/^[a-f0-9]{64}$/.test(row.sha256) || !Number.isSafeInteger(row.bytes)) throw new Error('Invalid ledger row');
  if(Buffer.byteLength(row.body,'utf8')!==row.bytes || createHash('sha256').update(row.body,'utf8').digest('hex')!==row.sha256) throw new Error('Ledger integrity failure');
  if(seen.has(row.sha256)) throw new Error('Duplicate ledger hash');
  seen.add(row.sha256);
  const record=JSON.parse(row.body);
  if(!record || typeof record!=='object' || Array.isArray(record)) throw new Error('Invalid research body');
  return {sha256:row.sha256,storedAt:row.stored_at,record,productionEligible:false};
 });
}
async function retrieveResearch(query){
 if(typeof query!=='function') throw new Error('Authorized query adapter required');
 const result=await query(EXPORT_SQL);
 return restoreResearch(result.rows);
}
function restoreExport(path){return restoreResearch(JSON.parse(readFileSync(path,'utf8')));}
module.exports={EXPORT_SQL,restoreResearch,retrieveResearch,restoreExport};
