'use strict';
const fs = require('fs');
const path = require('path');
const results = [];
function record(name, ok, detail) { results.push({ name, ok, detail }); console.log(`${ok ? 'OK' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); }
async function main() {
  console.log('\n=== FILE CHECKS ===');
  for (const f of ['server.js','gaps.js','verify.js','study.js','picks.js','matchup.js','normalize.js','tuning.js','tune.js','automation.js','td-context.js','fetch-data.js','smoke.js','index.html']) record(`file:${f}`, fs.existsSync(path.join(process.cwd(), f)));
  console.log('\n=== DATA CHECKS ===');
  for (const f of ['stats_player','pbp','snap_counts','schedules','weekly_rosters','depth_charts','injuries','players']) record(`data:${f}`, fs.existsSync(path.join(process.cwd(), 'data', f + '.json')));
  console.log('\n=== MODULE CHECKS ===');
  for (const m of ['gaps','study','picks','verify','matchup','normalize','tuning','tune','automation','td-context']) {
    try { require('./' + m); record(`require:${m}`, true); } catch (e) { record(`require:${m}`, false, String(e).slice(0, 140)); }
  }
  console.log('\n=== API CHECKS (server must be running) ===');
  const base = process.env.BASE || 'http://localhost:3000';
  try {
    const s = await (await fetch(base + '/api/state')).json(); record('api:state', s.currentWeek != null, `week=${s.currentWeek}, phase=${s.phase}`);
    const picks = await (await fetch(base + '/api/picks/' + (s.currentWeek - 1))).json(); record('api:picks', picks.picks?.length > 0, `${picks.picks?.length || 0} picks`);
    const auto = await (await fetch(base + '/api/automation')).json(); record('api:automation', auto.log?.length > 0, auto.log?.[0]?.summary || 'no runs');
  } catch (e) { record('api:state', false, 'server not running - start `node server.js`'); }
  const failed = results.filter(r => !r.ok);
  console.log(`\n=== ${failed.length === 0 ? 'ALL PASS' : failed.length + ' FAILED of ' + results.length} ===`);
  if (failed.length) console.log('Failed items:\n' + JSON.stringify(failed, null, 2));
}
main().catch(e => { console.error(e); process.exit(1); });
