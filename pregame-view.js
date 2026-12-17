'use strict';

function pregamePickView(pick) {
  if (!pick) return pick;
  const clean = JSON.parse(JSON.stringify(pick));
  for (const key of ['gradedAt', 'actual', 'hit', 'missLabel']) delete clean[key];
  return clean;
}

module.exports = { pregamePickView };
