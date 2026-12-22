'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const kinds = new Set(['recovered','pregame','halftime','postgame','correction']);
const time = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : NaN;
const nonempty = v => typeof v === 'string' && v.trim().length > 0;
const digest = b => crypto.createHash('sha256').update(b).digest('hex');
function validate(record) {
  if (!record || !kinds.has(record.kind) || record.schemaVersion !== 1 || !nonempty(record.gameId) || !Number.isFinite(time(record.capturedAt))) throw Error('invalid record envelope');
  if (record.kind === 'recovered') {
    if (!nonempty(record.sourceLocator) || !['summary','quotation'].includes(record.representation) || !nonempty(record.evidence)) throw Error('missing recovery provenance');
  }
  if (record.kind === 'pregame') {
    const cutoff = time(record.cutoff), kickoff = time(record.kickoff), capture = time(record.capturedAt);
    if (!(cutoff <= capture && capture < kickoff)) throw Error('invalid pregame timing');
    if (!nonempty(record.playerId) || !nonempty(record.market) || !Number.isFinite(record.threshold) || !['over','under','yes','no'].includes(record.side) || !nonempty(record.modelVersion)) throw Error('missing prediction identity');
    if (!Array.isArray(record.sources) || !record.sources.length || record.sources.some(s => !s || !nonempty(s.locator) || !/^[a-f0-9]{64}$/.test(s.sha256 || '') || !(time(s.availableAt) <= cutoff && time(s.retrievedAt) <= cutoff))) throw Error('invalid source evidence');
    if (!Array.isArray(record.supporting) || !record.supporting.length || !Array.isArray(record.opposing) || !Number.isInteger(record.sampleCount) || record.sampleCount < 1) throw Error('missing reasoning or sample');
  }
  if (['halftime','postgame','correction'].includes(record.kind) && !/^[a-f0-9]{64}$/.test(record.parentDigest || '')) throw Error('missing parent reference');
  if (record.kind === 'halftime' && (!(time(record.kickoff) <= time(record.marketAt) && time(record.marketAt) <= time(record.capturedAt)) || !nonempty(record.gameState))) throw Error('invalid halftime evidence');
  if (record.kind === 'postgame' && (!nonempty(record.sourceLocator) || !nonempty(record.settlementRule) || !['hit','miss','push','held','void'].includes(record.grade) || (!['held','void'].includes(record.grade) && !Number.isFinite(record.actual)))) throw Error('invalid grading evidence');
  if (record.kind === 'correction' && !nonempty(record.reason)) throw Error('missing correction reason');
  if (Object.hasOwn(record,'authenticated') || Object.hasOwn(record,'durableAt')) throw Error('self-attested authentication forbidden');
  return true;
}
function appendLocal(directory, record) {
  validate(record);
  const bytes = Buffer.from(JSON.stringify(record));
  const sha256 = digest(bytes);
  fs.mkdirSync(directory,{recursive:true});
  fs.writeFileSync(path.join(directory,sha256+'.json'),bytes,{flag:'wx'});
  return {sha256,bytes:bytes.length};
}
function readLocal(directory, ref) {
  if (!/^[a-f0-9]{64}$/.test(ref.sha256 || '') || !Number.isSafeInteger(ref.bytes) || ref.bytes < 1) throw Error('invalid reference');
  const bytes = fs.readFileSync(path.join(directory,ref.sha256+'.json'));
  if (bytes.length !== ref.bytes || digest(bytes) !== ref.sha256) throw Error('integrity mismatch');
  const record = JSON.parse(bytes);
  validate(record);
  return record;
}
// Local staging is NOT durable storage or proof of pregame authentication.
module.exports = {validate,appendLocal,readLocal};
