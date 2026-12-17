'use strict';

function wilsonLowerBound(hits, n, z = 1.96) {
  if (!Number.isFinite(Number(hits)) || !Number.isFinite(Number(n)) || n <= 0) return null;
  const p = hits / n, z2 = z * z, denominator = 1 + z2 / n;
  const center = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p) / n) + (z2 / (4 * n * n)));
  return Math.max(0, (center - margin) / denominator);
}

function sideEvidence(values, threshold, side) {
  const known = (values || []).filter(v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))).map(Number);
  const pushes = known.filter(v => v === Number(threshold)).length;
  const decisive = known.filter(v => v !== Number(threshold));
  const hits = decisive.filter(v => side === 'under' ? v < Number(threshold) : v > Number(threshold)).length;
  const misses = decisive.length - hits;
  return {
    appearances: (values || []).length, known: known.length, missing: (values || []).length - known.length,
    pushes, n: decisive.length, hits, misses,
    rate: decisive.length ? hits / decisive.length : null,
    wilsonLower: wilsonLowerBound(hits, decisive.length),
  };
}


function wilsonUpperBound(hits, n, z = 1.96) {
  if (!Number.isFinite(Number(hits)) || !Number.isFinite(Number(n)) || n <= 0) return null;
  const p = hits / n, z2 = z * z, denominator = 1 + z2 / n;
  const center = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p) / n) + (z2 / (4 * n * n)));
  return Math.min(1, (center + margin) / denominator);
}

function baselineGroupKey(candidate) {
  const position = String(candidate.position || candidate.player?.position || 'UNKNOWN').toUpperCase();
  const prop = String(candidate.prop || 'UNKNOWN');
  const side = String(candidate.recommendedSide || 'UNKNOWN').toLowerCase();
  return `${position}|${prop}|${side}`;
}

// Conservative historical advantage: the weaker of the player's recent and
// season Wilson lower bounds must exceed the prior-week cohort's Wilson upper
// bound for the same position, market and side. This is an evidence margin,
// not a forward probability.
function rankAgainstHistoricalBaseline(candidates, baselineByGroup) {
  const scored = (candidates || []).map(candidate => {
    const group = baselineGroupKey(candidate);
    const baseline = baselineByGroup instanceof Map ? baselineByGroup.get(group) : null;
    const side = candidate.recommendedSide;
    const evidence = candidate.evidence?.[side] || {};
    const recentLower = evidence.recent?.wilsonLower;
    const seasonLower = evidence.season?.wilsonLower;
    const candidateLowerBound = Number.isFinite(recentLower) && Number.isFinite(seasonLower)
      ? Math.min(recentLower, seasonLower) : null;
    const n = Number(baseline?.n || 0), hits = Number(baseline?.hits || 0);
    const baselineUpperBound = wilsonUpperBound(hits, n);
    const conservativeEdge = candidateLowerBound != null && baselineUpperBound != null
      ? candidateLowerBound - baselineUpperBound : null;
    return { ...candidate, rankingGroup: group, baselineEvidence: { hits, n,
      rate: n ? hits / n : null, wilsonUpper: baselineUpperBound },
      candidateLowerBound, conservativeEdge };
  }).sort((a, b) => {
    const av = Number.isFinite(a.conservativeEdge) ? a.conservativeEdge : -Infinity;
    const bv = Number.isFinite(b.conservativeEdge) ? b.conservativeEdge : -Infinity;
    return bv - av ||
      compareNullableDescending(a.candidateLowerBound, b.candidateLowerBound) ||
      String(a.player?.full_name || a.player?.name || a.player || '').localeCompare(
        String(b.player?.full_name || b.player?.name || b.player || ''));
  });
  let rank = 0;
  for (const row of scored) {
    if (row.conservativeEdge != null && row.conservativeEdge > 0) {
      rank++;
      row.candidateRank = rank;
      row.rankingStatus = 'positive_conservative_historical_edge';
    } else {
      row.candidateRank = null;
      row.rankingStatus = row.conservativeEdge == null ? 'insufficient_comparable_baseline' : 'no_positive_conservative_edge';
    }
  }
  return scored;
}

function compareNullableDescending(a, b) {
  const av = Number.isFinite(a) ? a : -Infinity, bv = Number.isFinite(b) ? b : -Infinity;
  return bv - av;
}

function rankCandidates(candidates, forcedSide = null) {
  return (candidates || []).slice().sort((a, b) => {
    const sideA = forcedSide || a.recommendedSide || 'over';
    const sideB = forcedSide || b.recommendedSide || 'over';
    const ae = a.evidence?.[sideA] || {}, be = b.evidence?.[sideB] || {};
    return compareNullableDescending(ae.recent?.wilsonLower, be.recent?.wilsonLower) ||
      compareNullableDescending(ae.season?.wilsonLower, be.season?.wilsonLower) ||
      compareNullableDescending(ae.recent?.rate, be.recent?.rate) ||
      compareNullableDescending(ae.season?.rate, be.season?.rate) ||
      compareNullableDescending(ae.recent?.n, be.recent?.n) ||
      compareNullableDescending(ae.season?.n, be.season?.n) ||
      String(a.player?.full_name || a.player?.name || a.player?.gsis_id || '').localeCompare(
        String(b.player?.full_name || b.player?.name || b.player?.gsis_id || ''));
  });
}


function comparableGroupKey(candidate) {
  const position = String(candidate.player?.position || candidate.position || 'UNKNOWN').toUpperCase();
  const prop = String(candidate.prop || 'UNKNOWN');
  const side = String(candidate.recommendedSide || 'UNKNOWN').toLowerCase();
  return `${position}|${prop}|${side}`;
}

// Rank only candidates that represent the same position, market and side.
// Different prop markets have different base rates and cannot be meaningfully
// ordered by raw hit-rate confidence bounds on one global leaderboard.
function rankWithinComparableGroups(candidates) {
  const groups = new Map();
  for (const candidate of candidates || []) {
    const key = comparableGroupKey(candidate);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(candidate);
  }
  const ranked = [];
  for (const [group, rows] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const sorted = rankCandidates(rows);
    sorted.forEach((candidate, index) => ranked.push({
      ...candidate,
      rankingGroup: group,
      historicalEvidenceRank: index + 1,
      legacyGlobalRank: candidate.historicalEvidenceRank ?? null,
    }));
  }
  return ranked;
}

module.exports = { wilsonLowerBound, wilsonUpperBound, sideEvidence, rankCandidates, comparableGroupKey, rankWithinComparableGroups, baselineGroupKey, rankAgainstHistoricalBaseline };
