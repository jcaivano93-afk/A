'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {restoreResearch,retrieveResearch,EXPORT_SQL}=require('./ledger-adapter');
function row(body){return {body,bytes:Buffer.byteLength(body),sha256:createHash('sha256').update(body).digest('hex'),stored_at:'2026-12-26T00:00:00Z'};}
test('valid UTF-8 and fail closed even when body claims eligibility',()=>{const r=restoreResearch([row('{"name":"é","productionEligible":true}')]);assert.equal(r[0].productionEligible,false);});
test('reject altered body',()=>{const r=row('{}');r.body='[]';assert.throws(()=>restoreResearch([r]));});
test('reject byte mismatch',()=>{const r=row('{}');r.bytes++;assert.throws(()=>restoreResearch([r]));});
test('reject duplicate hash',()=>{const r=row('{}');assert.throws(()=>restoreResearch([r,r]));});
test('reject invalid JSON and non-object',()=>{for(const b of ['x','null','[]'])assert.throws(()=>restoreResearch([row(b)]));});
test('authorized query injection uses fixed select',async()=>{const result=await retrieveResearch(async sql=>{assert.equal(sql,EXPORT_SQL);return {rows:[row('{}')]};});assert.equal(result.length,1);});
test('query errors propagate',async()=>{await assert.rejects(retrieveResearch(async()=>{throw Error('offline');}));});
