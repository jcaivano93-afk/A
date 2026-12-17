'use strict';
const fs = require('fs');
const path = require('path');
const T = require('./tuning');
const WEIGHTS_FILE = path.join(__dirname, 'weights.json');
const RESTING_FILE = path.join(__dirname, 'resting-risks.json');
function loadWeights() { return null; } // Ignore legacy weights until a validated time-split trainer exists.
function saveWeights(report) { fs.writeFileSync(WEIGHTS_FILE, JSON.stringify(report, null, 2)); }
function loadResting() { try { return JSON.parse(fs.readFileSync(RESTING_FILE, 'utf8')); } catch (e) { return {}; } }
function restingRisk(team, week) { const r = loadResting()[week]?.[team]; return r && r.status === 'confirmed' ? r : null; }
function fit() { return { disabled: true, reason: 'Weight fitting is paused until immutable pregame feature snapshots and chronological out-of-sample validation are available.' }; }
function rollingCV() { return { disabled: true, reason: 'Rolling CV is paused: the legacy evaluator used future-inclusive study features and an incorrectly directed side outcome.' }; }

async function checkResting({ week, teams, searchFn }) {
  if (week < 17) return { skipped: 'only weeks 17-18' };
  const risks = loadResting(), weekRisks = risks[week] || {};
  for (const team of teams) {
    if (weekRisks[team]) continue;
    try {
      const results = searchFn ? await searchFn(`${team} resting starters week ${week} 2026`) : [];
      const hit = (results || []).find(r => { const t = ((r.title || '') + ' ' + (r.snippet || '')).toLowerCase(); return t.includes(team.toLowerCase()) && (t.includes('rest') || t.includes('inactive')); });
      weekRisks[team] = hit ? { status: 'confirmed', reason: 'search confirmed', url: hit.url } : { status: 'not-confirmed' };
    } catch (e) { weekRisks[team] = { status: 'unknown', reason: String(e) }; }
  }
  risks[week] = weekRisks; fs.writeFileSync(RESTING_FILE, JSON.stringify(risks, null, 2));
  return { week, teamsChecked: teams.length, risks: weekRisks };
}
module.exports = { fit, rollingCV, checkResting, loadWeights, loadResting, restingRisk };
