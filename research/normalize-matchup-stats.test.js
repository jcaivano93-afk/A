'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {restoreResearch}=require('./ledger-adapter');
const {normalizeMatchupStats}=require('./normalize-matchup-stats');
function row(evidence){const body=JSON.stringify({schemaVersion:1,kind:'recovered',evidence});return {body,bytes:Buffer.byteLength(body),sha256:createHash('sha256').update(body).digest('hex'),stored_at:'2026-12-26T12:00:00Z'};}
const normalize=(...rows)=>normalizeMatchupStats(restoreResearch(rows));
const rb=(taylor,alt=[])=>row({id:'ind_rb_routes_v1',columns:['week','routes','targets','receptions','yards'],taylor,mcgowan:[],redzoneiqTaylorRoutes:alt,holds:['unverified source']});
test('zero and unknown preserved, identity and production held',()=>{const n=normalize(rb([[15,20,0,0,null]]));assert.equal(n.observations.length,4);assert.equal(n.observations.find(o=>o.metric==='targets').value,0);assert.equal(n.observations.find(o=>o.metric==='receiving_yards').value,null);assert.ok(n.observations.every(o=>o.officialPlayerId===null&&o.officialGameId===null&&!o.productionEligible&&o.sourceHolds.includes('unverified source')));});
test('provider differences retained without overwriting',()=>{const n=normalize(rb([[15,20,5,5,30]],[[15,25]]));assert.equal(n.providerDifferences.length,1);assert.deepEqual(n.providerDifferences[0].observations.map(o=>o.value),[20,25]);assert.equal(n.conflicts.length,0);});
test('same-scope duplicate values are reported, not summed',()=>{const n=normalize(rb([[15,20,5,5,30]]),rb([[15,21,5,5,30]]));assert.equal(n.conflicts.length,1);assert.equal(n.repeated.length,3);assert.equal(n.observations.length,8);});
test('malformed row not padded with zero',()=>{const n=normalize(rb([[15,20,5]]));assert.equal(n.errors.length,1);assert.equal(n.observations.length,0);});
test('unmapped evidence remains accounted for',()=>{const n=normalize(row({id:'unrecognized',payload:[1,2]}));assert.equal(n.deferred.length,1);assert.equal(n.deferred[0].observationCount,0);assert.equal(n.productionEligible,false);});
