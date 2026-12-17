'use strict';

function pregamePickView(pick) {
  if (!pick) return pick;
  const clean = JSON.parse(JSON.stringify(pick));
  for (const key of ['gradedAt', 'actual', 'hit', 'missLabel']) delete clean[key];
  return clean;
}

function isVerifiedFrozenMatchup(detail) {
  return Boolean(detail && detail.contextPolicy === 'target-specific-v2' &&
    detail.pregameCutoff?.sourceAsOfKickoff === true &&
    detail.pregameCutoff?.targetGameId);
}

module.exports = { pregamePickView, isVerifiedFrozenMatchup };
