'use strict';
const fs = require('fs');
const path = require('path');
const T = require('./tuning');
const WEIGHTS_FILE = path.join(__dirname, 'weights.json');
const RESTING_FILE = path.join(__dirname, 'resting-risks.json');
function loadWeights() { try { return JSON.parse(fs.readFileSync(WEIGHTS_FILE, 'utf8')).weights; } catch (e) { return null; } }
function saveWeights(report) { fs.writeFileSync(WEIGHTS_FILE, JSON.stringify(report, null, 2)); }
function loadResting() { try { return JSON.parse(fs.readFileSync(RESTING_FILE, 'utf8')); } catch (e) { return {}; } }
function restingRisk(team, week) { const r = loadResting()[week]?.[team]; return r && r.status === 'confirmed' ? r : null; }
function fit({ gradedPicks, study }) {
  const outcomes = gradedPicks.filter(p => p.week >= 4 && p.week <= 10 && p.gradedAt != null).map(p => ({ pick: p, hit: p.hit }));
  if (outcomes.length < 20) return { error: `only ${outcomes.length} graded picks in weeks 4-10` };
  const report = T.fitWeights({ outcomes, study, current: T.DEFAULT_WEIGHTS }); saveWeights(report); return report;
}
function rollingCV({ gradedPicks, study }) {
  const results = [];
  for (let wk = 5; wk <= 10; wk++) {
    const train = gradedPicks.filter(p => p.week >= 4 && p.week < wk && p.gradedAt != null);
    const test = gradedPicks.filter(p => p.week === wk && p.gradedAt != null);
    if (train.length < 10 || !test.length) { results.push({ week: wk, skipped: true }); continue; }
    const fit_ = T.fitWeights({ outcomes: train.map(p => ({ pick: p, hit: p.hit })), study, current: T.DEFAULT_WEIGHTS });
    let ll = 0;
    for (const p of test) { try { const prob = T.chanceUnder({ pick: p, weights: fit_.weights, study }); ll += T.logLoss(prob, p.hit ? 1 : 0); } catch (e) {} }
    results.push({ week: wk, weights: fit_.weights, meanLogLoss: +(ll / test.length).toFixed(4), n: test.length });
  }
  const finalW = results.filter(r => r.weights).pop()?.weights, firstW = results.filter(r => r.weights)[0]?.weights;
  const converged = finalW && firstW && ['opp', 'across', 'setup'].every(k => Math.abs(finalW[k] - firstW[k]) < 0.15);
  return { converged, byWeek: results };
}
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
