'use strict';

// Research-only feature. No ranking or prediction side effects.
const held = reason => ({status:'held', reason});
const timestamp = value => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
const identifier = value => typeof value === 'string' && value.trim().length > 0;
const count = value => Number.isSafeInteger(value) && value >= 0;

function workloadFeature(rows, options = {}) {
  const {playerId, team, cutoff} = options;
  const end = timestamp(cutoff);
  if (!Array.isArray(rows) || !identifier(playerId) || !identifier(team) || !Number.isFinite(end)) return held('invalid_input');
  const history = [];
  const seen = new Set();
  for (const row of rows) {
    if (!row || typeof row !== 'object') return held('invalid_row');
    if (row.playerId !== playerId) continue;
    const start = timestamp(row.kickoff);
    if (!Number.isFinite(start)) return held('invalid_kickoff');
    if (start >= end) continue;
    if (!identifier(row.gameId) || !identifier(row.team)) return held('invalid_identity');
    if (seen.has(row.gameId)) return held('duplicate_game');
    seen.add(row.gameId);
    history.push({row,start});
  }
  history.sort((a,b) => b.start-a.start);
  const appearances = [];
  let previousStart = null;
  for (const {row,start} of history) {
    // Stop at the last team boundary, including a trade away and back.
    if (row.team !== team) break;
    if (previousStart === start) return held('ambiguous_game_order');
    previousStart = start;
    const observed = timestamp(row.observedAt);
    if (row.verified !== true || !Number.isFinite(observed) || observed <= start || observed >= end) return held('unverified_or_late_evidence');
    if (row.played === false) continue;
    if (row.played !== true) return held('unknown_participation');
    const p = row.playerCarries, t = row.teamHalfbackCarries;
    if (!count(p) || !count(t) || t === 0 || p > t) return held('invalid_or_missing_carries');
    appearances.push(row);
    if (appearances.length === 5) break;
  }
  if (appearances.length < 5) return held('insufficient_current_team_history');
  const pooled = group => {
    const playerCarries = group.reduce((sum,r)=>sum+r.playerCarries,0);
    const teamHalfbackCarries = group.reduce((sum,r)=>sum+r.teamHalfbackCarries,0);
    return {playerCarries,teamHalfbackCarries,share:playerCarries/teamHalfbackCarries,gameIds:group.map(r=>r.gameId)};
  };
  const recent = pooled(appearances.slice(0,2));
  const earlier = pooled(appearances.slice(2));
  return {status:'ok',earlierShare:earlier.share,recentShare:recent.share,delta:recent.share-earlier.share,earlier,recent};
}
module.exports = {workloadFeature};
