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


const T95 = [null, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306,
  2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101,
  2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048,
  2.045, 2.042];

function tCritical95(df) {
  return df >= 30 ? 1.96 : (T95[df] || 1.96);
}

function playerPropValues(studyPlayer, prop, period) {
  if (period === 'recent') {
    const recent = studyPlayer?.tendencies?.[prop]?.last5;
    if (Array.isArray(recent)) return recent;
    return (studyPlayer?.fullGames || []).slice(-5).map(game => game.stats?.[prop] ?? null);
  }
  return (studyPlayer?.fullGames || []).map(game => game.stats?.[prop] ?? null);
}

function peerRateSummary(candidate, studyPlayers, period) {
  const candidateId = String(candidate.player?.gsis_id || candidate.playerId || '');
  const position = String(candidate.player?.position || candidate.position || '').toUpperCase();
  const prop = String(candidate.prop || '');
  const threshold = Number(candidate.usualNumber ?? candidate.referenceThreshold);
  const side = String(candidate.recommendedSide || '').toLowerCase();
  const rates = [];
  for (const [id, peer] of Object.entries(studyPlayers || {})) {
    if (String(id) === candidateId || String(peer?.position || '').toUpperCase() !== position) continue;
    const values = playerPropValues(peer, prop, period);
    const evidence = sideEvidence(values, threshold, side);
    if (evidence.n >= 4 && evidence.rate != null) rates.push(evidence.rate);
  }
  if (rates.length < 2) return { players: rates.length, meanRate: null, variance: null };
  const meanRate = rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
  const variance = rates.reduce((sum, rate) => sum + (rate - meanRate) ** 2, 0) / (rates.length - 1);
  return { players: rates.length, meanRate, variance };
}

function peerRelativeLowerEdge(candidateEvidence, peerSummary) {
  const n = Number(candidateEvidence?.n || 0);
  const rate = candidateEvidence?.rate;
  const peers = Number(peerSummary?.players || 0);
  if (n < 4 || !Number.isFinite(rate) || peers < 2 ||
      !Number.isFinite(peerSummary.meanRate) || !Number.isFinite(peerSummary.variance)) return null;
  const standardError = Math.sqrt((rate * (1 - rate) / n) + (peerSummary.variance / peers));
  return (rate - peerSummary.meanRate) - tCritical95(peers - 1) * standardError;
}

// Match the candidate against other players at the same position and market,
// applying the candidate's exact historical reference threshold to every peer.
// Each peer contributes one player-level rate, avoiding domination by players
// with unusually long histories. The candidate is excluded from its own cohort.
function rankAgainstPeerBaseline(candidates, studyPlayers) {
  const scored = (candidates || []).map(candidate => {
    const side = String(candidate.recommendedSide || '').toLowerCase();
    const evidence = candidate.evidence?.[side] || {};
    const recentPeers = peerRateSummary(candidate, studyPlayers, 'recent');
    const seasonPeers = peerRateSummary(candidate, studyPlayers, 'season');
    const recentLowerEdge = peerRelativeLowerEdge(evidence.recent, recentPeers);
    const seasonLowerEdge = peerRelativeLowerEdge(evidence.season, seasonPeers);
    const conservativeEdge = recentLowerEdge != null && seasonLowerEdge != null
      ? Math.min(recentLowerEdge, seasonLowerEdge) : null;
    return { ...candidate,
      rankingGroup: baselineGroupKey(candidate),
      peerBaseline: { recent: recentPeers, season: seasonPeers },
      recentPeerLowerEdge: recentLowerEdge,
      seasonPeerLowerEdge: seasonLowerEdge,
      conservativeEdge,
    };
  }).sort((a, b) => {
    const av = Number.isFinite(a.conservativeEdge) ? a.conservativeEdge : -Infinity;
    const bv = Number.isFinite(b.conservativeEdge) ? b.conservativeEdge : -Infinity;
    return bv - av ||
      String(a.player?.full_name || a.player?.name || a.player || '').localeCompare(
        String(b.player?.full_name || b.player?.name || b.player || ''));
  });
  let rank = 0;
  for (const row of scored) {
    if (row.conservativeEdge != null && row.conservativeEdge > 0) {
      row.candidateRank = ++rank;
      row.rankingStatus = 'positive_peer_relative_conservative_edge';
    } else {
      row.candidateRank = null;
      row.rankingStatus = row.conservativeEdge == null
        ? 'insufficient_peer_evidence' : 'no_positive_peer_relative_edge';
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

module.exports = { wilsonLowerBound, wilsonUpperBound, sideEvidence, rankCandidates, comparableGroupKey, rankWithinComparableGroups, baselineGroupKey, rankAgainstHistoricalBaseline, rankAgainstPeerBaseline, peerRateSummary, peerRelativeLowerEdge, tCritical95 };
