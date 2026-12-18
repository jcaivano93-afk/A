'use strict';

function formatLastFive(values) {
  if (!Array.isArray(values) || values.length === 0) return '—';
  return values.map(value => value == null || (typeof value === 'string' && value.trim() === '')
    ? '?' : String(value)).join(' / ');
}

module.exports = { formatLastFive };
