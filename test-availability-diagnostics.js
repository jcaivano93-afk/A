'use strict';

const assert = require('node:assert/strict');
const G = require('./gaps');

const audits = [
  { gsis_id: 'p1', name: 'Player One', team: 'TB', position: 'WR',
    injury: { status: 'unknown', injuryRecordFound: false, rosterRecordFound: true, rosterStatus: 'Active' } },
  { gsis_id: 'p2', name: 'Player Two', team: 'TB', position: 'RB',
    injury: { status: 'unknown', injuryRecordFound: true, rosterRecordFound: true, report: 'Not Submitted' } },
  { gsis_id: 'p3', name: 'Player Three', team: 'NO', position: 'QB',
    injury: { status: 'questionable', injuryRecordFound: true, rosterRecordFound: true, report: 'Questionable' } },
  { gsis_id: 'p4', name: 'Player Four', team: 'NO', position: 'TE',
    injury: { status: 'available', injuryRecordFound: true, rosterRecordFound: true, report: null } },
  { gsis_id: 'p5', name: 'Player Five', team: 'NO', position: 'DE',
    injury: { status: 'out', injuryRecordFound: true, rosterRecordFound: true, report: 'Out' } },
];

const summary = G.summarizeAvailabilityAudits(audits);
assert.equal(summary.total, 5);
assert.deepEqual(summary.byStatus, { unknown: 2, questionable: 1, available: 1, out: 1 });
assert.deepEqual(summary.unknownReasons, {
  no_injury_record: 1,
  injury_record_unrecognized_status: 1,
  missing_identity: 0,
  other: 0,
});
assert.deepEqual(summary.byInjuryRecord, { found: 4, missing: 1 });
assert.deepEqual(summary.byRosterRecord, { found: 5, missing: 0 });
assert.deepEqual(summary.byTeam, { TB: 2, NO: 3 });
assert.deepEqual(summary.byPosition, { WR: 1, RB: 1, QB: 1, TE: 1, DE: 1 });
assert.equal(summary.unknownPlayers.length, 2);
assert.equal(summary.unknownPlayers.find(p => p.gsis_id === 'p1').reason, 'no_injury_record');
assert.equal(summary.unknownPlayers.find(p => p.gsis_id === 'p2').reportStatus, 'Not Submitted');

console.log('PASS reason-level availability diagnostics');
