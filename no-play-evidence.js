'use strict';

// Accept only explicit provider values. Do not coerce booleans or arbitrary
// strings: Number(false) and Number(' ') both become zero.
function normalizeNoPlayStatus(value) {
  if (value === 0 || value === 1) return value;
  if (typeof value === 'string') {
    const normalized = value.trim();
    if (normalized === '0') return 0;
    if (normalized === '1') return 1;
  }
  return null;
}

module.exports = { normalizeNoPlayStatus };
