'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const G = require('./gaps');

const QUEUE_FILE = path.join(__dirname, 'verify-queue.json');
const LOG_FILE = path.join(__dirname, 'verify-log.json');
function loadJson(f, def) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } }
function saveJson(f, v) { fs.writeFileSync(f, JSON.stringify(v, null, 2)); }
let queue = loadJson(QUEUE_FILE, []);
let log = loadJson(LOG_FILE, []);

const VERIFY_BUDGET = { perEntity: 2, perDay: 10, monthlyTotal: G.SEARCH_BUDGET.monthly };
function todayKey() { return new Date().toISOString().slice(0, 10); }
function monthKey() { return new Date().toISOString().slice(0, 7); }
function entityKey(trigger) { const parts = [trigger.type, trigger.gsis_id || '', trigger.name || '', trigger.team || '', trigger.position || '', trigger.gameId || '']; return crypto.createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12); }

function verifyBudgetLeft(trigger) {
  const key = entityKey(trigger);
  if (log.filter(l => l.key === key).length >= VERIFY_BUDGET.perEntity) return { ok: false, reason: 'per-entity cap' };
  if (log.filter(l => l.ts && l.ts.slice(0, 10) === todayKey()).length >= VERIFY_BUDGET.perDay) return { ok: false, reason: 'per-day cap' };
  if (log.filter(l => l.ts && l.ts.slice(0, 7) === monthKey()).length >= VERIFY_BUDGET.monthlyTotal) return { ok: false, reason: 'monthly cap' };
  return { ok: true };
}

function buildQuery(trigger, ctx) {
  const { type, name, team, position } = trigger;
  const { away, home, dateLabel, isoDate } = ctx || {};
  let q = null;
  if (type === 'game-id-mismatch' && away && home && dateLabel) q = `${away} vs ${home} ${dateLabel} 2026`;
  else if (type === 'player-same-name' && name && team && position) q = `${name} ${team} ${position} 2026 depth chart`;
  else if (type === 'player-no-gsis' && name && team && position) q = `${name} ${position} ${team} 2026`;
  else if (type === 'missing-espn-id' && name && team) q = `${name} ${team} 2026 espn`;
  else if (type === 'missing-pfr-id' && name) q = `${name} pro-football-reference 2026`;
  else if (type === 'cross-source-conflict' && name && team && isoDate) q = `${name} ${team} injury ${isoDate} 2026`;
  if (!q) return { ok: false, reason: 'insufficient fields' };
  if (!/\b2026\b/.test(q)) return { ok: false, reason: 'query must contain 2026' };
  return { ok: true, query: q };
}

function validateResult(result, expect) {
  const reasons = [];
  const pub = result.publishedAt ? new Date(result.publishedAt) : null;
  const before = expect.beforeDate ? new Date(expect.beforeDate) : null;
  if (!pub) reasons.push('no publish date');
  else { if (pub.getUTCFullYear() !== 2026) reasons.push('not 2026'); if (before && pub >= before) reasons.push('after kickoff'); }
  const text = [result.title || '', result.snippet || '', result.url || ''].join(' ').toLowerCase();
  if (expect.team && !text.includes(expect.team.toLowerCase())) reasons.push('team not in result');
  if (expect.position && !text.includes(expect.position.toLowerCase())) reasons.push('position not in result');
  if (expect.name && !text.includes(expect.name.toLowerCase().split(/\s+/).pop())) reasons.push('name not in result');
  return { accepted: reasons.length === 0, reasons };
}

async function resolveTrigger(trigger, ctx, deps) {
  const idx = deps.playersIndex;
  if (trigger.gsis_id && idx.has(trigger.gsis_id)) return { status: 'verified', entity: idx.get(trigger.gsis_id), searched: false };
  if (trigger.espn_id || trigger.pfr_id) {
    for (const p of idx.values()) {
      if (trigger.espn_id && p.espn_id === trigger.espn_id) return { status: 'cross-walked', entity: p, searched: false };
      if (trigger.pfr_id && p.pfr_id === trigger.pfr_id) return { status: 'cross-walked', entity: p, searched: false };
    }
  }
  if (trigger.name) {
    const n = trigger.name.toLowerCase();
    const hits = Array.from(idx.values()).filter(p => {
      if ((p.display_name || '').toLowerCase() !== n) return false;
      if (trigger.team && (p.team || '').toLowerCase() !== trigger.team.toLowerCase()) return false;
      if (trigger.position && (p.position || '').toLowerCase() !== trigger.position.toLowerCase()) return false;
      return true;
    });
    if (hits.length === 1) return { status: 'likely', entity: hits[0], searched: false };
  }
  const b = buildQuery(trigger, ctx);
  if (!b.ok) { enqueue(trigger, b.reason); return { status: 'unresolved', searched: false, reason: b.reason }; }
  const budget = verifyBudgetLeft(trigger);
  if (!budget.ok) { enqueue(trigger, budget.reason); return { status: 'unresolved', searched: false, reason: budget.reason }; }
  let results;
  try { results = await deps.searchFn(b.query); } catch (e) { enqueue(trigger, 'search failed'); return { status: 'unresolved', searched: true }; }
  const expect = { name: trigger.name, team: trigger.team, position: trigger.position, beforeDate: trigger.beforeDate || (ctx && ctx.kickoffIso) || null };
  for (const r of results || []) {
    const v = validateResult(r, expect);
    log.push({ ts: new Date().toISOString(), key: entityKey(trigger), trigger: trigger.type, query: b.query, url: r.url, accepted: v.accepted, rejectReasons: v.reasons, publishedAt: r.publishedAt || null });
    saveJson(LOG_FILE, log);
    if (v.accepted) return { status: 'confirmed-search', searched: true, query: b.query, source: r.url, publishedAt: r.publishedAt };
  }
  enqueue(trigger, 'no valid result');
  return { status: 'unresolved', searched: true, reason: 'no valid result' };
}

function enqueue(trigger, reason) {
  const key = entityKey(trigger);
  const ex = queue.find(q => q.key === key);
  if (ex) { ex.lastReason = reason; ex.attempts = (ex.attempts || 0) + 1; ex.lastTriedAt = new Date().toISOString(); }
  else queue.push({ key, trigger, reason, attempts: 1, queuedAt: new Date().toISOString(), lastTriedAt: new Date().toISOString() });
  saveJson(QUEUE_FILE, queue);
}

module.exports = { resolveTrigger, buildQuery, validateResult, verifyBudgetLeft, entityKey, enqueue, VERIFY_BUDGET, getQueue: () => queue.slice(), getLog: () => log.slice() };
