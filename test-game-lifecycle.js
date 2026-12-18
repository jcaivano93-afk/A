'use strict';
const assert = require('node:assert/strict');
const { classifyGameStatus } = require('./game-lifecycle');
const game = { home_team: 'PHI', away_team: 'SEA', kickoff_iso: '2026-12-20T18:00:00.000Z' };
const event = state => ({ events: [{ date: game.kickoff_iso, competitions: [{
  competitors: [{ team: { abbreviation: 'SEA' } }, { team: { abbreviation: 'PHI' } }],
  status: { type: { state } },
}] }] });
assert.deepEqual(classifyGameStatus(game, { scoreboard: event('pre'), now: Date.parse('2026-12-19T00:00:00.000Z') }),
  { status: 'upcoming', label: 'Upcoming', source: 'ESPN scoreboard' });
assert.equal(classifyGameStatus(game, { scoreboard: event('in'), now: Date.parse('2026-12-20T19:00:00.000Z') }).status, 'in_progress');
assert.equal(classifyGameStatus(game, { scoreboard: event('post'), now: Date.parse('2026-12-21T00:00:00.000Z') }).status, 'completed');
assert.deepEqual(classifyGameStatus({ ...game, home_score: 27, away_score: 13 }, { now: Date.parse('2026-12-21T00:00:00.000Z') }),
  { status: 'completed', label: 'Final', source: 'NFLverse schedule scores' });
assert.equal(classifyGameStatus({ ...game, home_score: 0, away_score: 3 }, { now: Date.parse('2026-12-21T00:00:00.000Z') }).status, 'completed', 'zero scores remain valid final scores');
assert.equal(classifyGameStatus(game, { now: Date.parse('2026-12-21T00:00:00.000Z') }).status, 'past_kickoff');
assert.equal(classifyGameStatus(game, { now: Date.parse('2026-12-19T00:00:00.000Z') }).status, 'upcoming');
assert.equal(classifyGameStatus({ home_team: 'PHI', away_team: 'SEA' }).status, 'unknown');
console.log('PASS historical, in-progress and upcoming game classification');
