'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {restoreResearch}=require('./ledger-adapter');
const {normalizeResearch}=require('./normalize-ledger');
function row(record){const body=JSON.stringify(record);return {body,bytes:Buffer.byteLength(body),sha256:createHash('sha256').update(body).digest('hex'),stored_at:'2026-12-26T12:00:00Z'};}
const normalize=(...rows)=>normalizeResearch(restoreResearch(rows));
test('all recognized kinds remain research only',()=>{for(const kind of ['checkpoint','correction','recovered','source','postgame']){const [n]=normalize(row({schemaVersion:1,kind,productionEligible:true}));assert.equal(n.kind,kind);assert.equal(n.productionEligible,false);assert.ok(n.holds.includes('statistical_certification_required'));assert.ok(n.holds.includes('pregame_source_timing_unverified'));}});
test('all five reference fields link and duplicates collapse',()=>{const p=row({schemaVersion:1,kind:'source'});const c=row({schemaVersion:1,kind:'correction',parent:p.sha256,parentDigest:p.sha256,parents:[p.sha256],prior:{sha:p.sha256},supersedes:p.sha256});const n=normalize(p,c)[1];assert.deepEqual(n.linked,[p.sha256]);assert.deepEqual(n.unresolved,[]);assert.equal(n.productionEligible,false);});
test('unresolved correction reference remains held',()=>{const p=row({schemaVersion:1,kind:'source'});const n=normalize(p,row({schemaVersion:1,kind:'correction',parents:[p.sha256,'f'.repeat(64)]}))[1];assert.equal(n.linked.length,1);assert.deepEqual(n.unresolved,['f'.repeat(64)]);assert.ok(n.holds.includes('correction_lineage_unresolved'));});
test('correction without reference remains held',()=>{assert.ok(normalize(row({schemaVersion:1,kind:'correction'}))[0].holds.includes('correction_lineage_unresolved'));});
test('postgame is held separately',()=>{assert.ok(normalize(row({schemaVersion:1,kind:'postgame'}))[0].holds.includes('postgame_only'));});
test('unknown version and kind are held',()=>{const [n]=normalize(row({schemaVersion:2,kind:'unknown'}));assert.equal(n.kind,null);assert.ok(n.holds.includes('unsupported_schema'));assert.ok(n.holds.includes('unknown_kind'));});
test('string version one accepted and originals preserved',()=>{const original={schemaVersion:'1',kind:'checkpoint',evidence:{yards:null,attempts:0}};const [n]=normalize(row(original));assert.deepEqual(n.record,original);assert.ok(!n.holds.includes('unsupported_schema'));});
