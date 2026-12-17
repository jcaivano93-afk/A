'use strict';

function phaseFor(week, frozenCount = 0) {
  if (week == null || String(week).trim() === '') return 'Status unavailable';
  const w = Number(week);
  if (!Number.isFinite(w)) return 'Status unavailable';
  if (w <= 3) return 'Study only';
  if (w <= 10) return 'Practice';
  if (w <= 14) return 'Final exam - method frozen';
  return Number(frozenCount) > 0
    ? 'Live validation - pregame freezes recorded'
    : 'Live validation - awaiting first pregame freeze';
}

module.exports = { phaseFor };
