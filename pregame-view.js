'use strict';

const { isAllowedActiveResearchPropForPosition, isExcludedPlayer } = require('./prop-catalog');

function cleanActiveCandidate(candidate) {
  if (!candidate?.player || isExcludedPlayer(candidate.player)) return null;
  return isAllowedActiveResearchPropForPosition(candidate.player.position, candidate.prop) ? candidate : null;
}

function activePick(pick) {
  if (!pick) return null;
  const sourceCandidates = Array.isArray(pick.candidateProps) && pick.candidateProps.length
    ? pick.candidateProps : [pick];
  const candidateProps = sourceCandidates.map(cleanActiveCandidate).filter(Boolean);
  if (!candidateProps.length) return null;
  const selected = cleanActiveCandidate(pick) || candidateProps[0];
  return { ...pick, ...selected, candidateProps, candidateCount: candidateProps.length };
}

function pregamePickView(pick) {
  const active = activePick(pick);
  if (!active) return null;
  const clean = JSON.parse(JSON.stringify(active));
  for (const key of ['gradedAt', 'actual', 'hit', 'missLabel']) delete clean[key];
  return clean;
}

function isVerifiedFrozenMatchup(detail) {
  return Boolean(detail && detail.contextPolicy === 'target-specific-v2' &&
    detail.pregameCutoff?.sourceAsOfKickoff === true &&
    detail.pregameCutoff?.targetGameId);
}

module.exports = { cleanActiveCandidate, activePick, pregamePickView, isVerifiedFrozenMatchup };
