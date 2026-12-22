'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {upload,restore,pathname}=require('./research-ledger-storage');
const record={schemaVersion:1,kind:'recovered',gameId:'synthetic',capturedAt:'2026-12-22T00:00:00Z',sourceLocator:'fixture',representation:'summary',evidence:'synthetic only'};
function fixture(){
 const objects=new Map();
 return {objects,token:'fixture',put:async(key,body,opts)=>{
 assert.equal(opts.access,'private');assert.equal(opts.allowOverwrite,false);assert.equal(opts.addRandomSuffix,false);
 if(objects.has(key))throw Error('exists');objects.set(key,Buffer.from(body));
 },get:async(key,opts)=>{
 assert.equal(opts.access,'private');assert.equal(opts.useCache,false);
 return objects.has(key)?{statusCode:200,stream:new Response(objects.get(key)).body}:null;
 }};
}
test('private upload and independent readback',async()=>{const f=fixture();const ref=await upload(record,f);assert.deepEqual(await restore(ref,f),record);await assert.rejects(upload(record,f),/exists/);});
test('reject corrupt bytes and missing objects',async()=>{const f=fixture();const ref=await upload(record,f);f.objects.set(pathname(ref),Buffer.alloc(ref.bytes));await assert.rejects(restore(ref,f),/integrity/);await assert.rejects(restore({...ref,sha256:'a'.repeat(64)},f),/unavailable/);});
test('reject wrong size and self-authentication',async()=>{const f=fixture();const ref=await upload(record,f);await assert.rejects(restore({...ref,bytes:ref.bytes+1},f),/integrity/);await assert.rejects(upload({...record,authenticated:true},f));});
