'use strict';

const { spawnSync } = require('node:child_process');

const steps = [
  ['node', ['--check', 'server.js']],
  ['node', ['--check', 'automation.js']],
  ['node', ['--check', 'audit-live-data.js']],
  ['node', ['--check', 'build-snapshot.js']],
  ['node', ['--test', 'test-source-registry-contract.js']],
  ['npm', ['run', 'test:picks']],
  ['npm', ['run', 'test:defense']],
  ['node', ['test-normalize-integrity.js']],
  ['node', ['--test', 'test-injury-evidence-contract.js']],
  ['node', ['--test', 'test-official-inactive-evidence-contract.js']],
  ['node', ['test-game-day-availability.js']],
  ['node', ['--test', 'test-no-play-evidence-contract.js']],
  ['node', ['--test', 'test-no-play-compatibility-edge-cases.js']],
  ['node', ['test-study-integrity.js']],
  ['node', ['test-matchup-integrity.js']],
  ['node', ['test-player-audit-integrity.js']],
  ['node', ['test-pregame-eligibility.js']],
  ['node', ['test-automation-refresh.js']],
  ['node', ['test-pregame-view.js']],
  ['node', ['test-display-format.js']],
  ['node', ['test-freeze-monitor.js']],
  ['node', ['test-game-lifecycle.js']],
  ['node', ['test-snapshot-cache.js']],
  ['node', ['test-probability-integrity.js']],
  ['node', ['test-candidate-ranking.js']],
  ['node', ['test-automation-grade-immutability.js']],
  ['node', ['--test', 'test/active-prop-api.test.js']],
  ['node', ['--test', 'test/all-prop-markets.test.js']],
  ['node', ['--test', 'test/defense-aggregation.test.js']],
  ['node', ['--test', 'test/defense-completeness.test.js']],
  ['node', ['--test', 'test/depth-chart-normalization.test.js']],
  ['node', ['--test', 'test/longest-reception.test.js']],
  ['node', ['--test', 'test/player-adjudication.test.js']],
  ['node', ['--test', 'test/player-appearances.test.js']],
  ['node', ['--test', 'test/player-audit.test.js']],
  ['node', ['--test', 'test/player-news-adjudication.integration.test.js']],
  ['node', ['--test', 'test/player-news-search.test.js']],
  ['node', ['--test', 'test/pregame-evidence.test.js']],
  ['node', ['--test', 'test/prop-scope.test.js']],
  ['node', ['--test', 'test/source-schema.test.js']],
  ['node', ['test-espn-injuries.js']],
  ['node', ['test-walk-forward.js']],
];

const failures = [];
for (let index = 0; index < steps.length; index += 1) {
  const [command, args] = steps[index];
  const label = [command, ...args].join(' ');
  process.stdout.write(`\n[TEST ${index + 1}/${steps.length}] ${label}\n`);
  const executable = command === 'node' ? process.execPath : command;
  const result = spawnSync(executable, args, { stdio: 'inherit', env: process.env });
  if (result.error || result.status !== 0) {
    failures.push({ label, status: result.status, error: result.error ? String(result.error) : null });
    process.stderr.write(`[FAILED] ${label}\n`);
  } else {
    process.stdout.write(`[PASSED] ${label}\n`);
  }
}

process.stdout.write(`\nCompleted ${steps.length} test commands; ${steps.length - failures.length} passed; ${failures.length} failed.\n`);
if (failures.length) {
  for (const failure of failures) process.stderr.write(` - ${failure.label}: ${failure.error || 'exit ' + failure.status}\n`);
  process.exitCode = 1;
}
