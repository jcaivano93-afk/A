'use strict';

function formatLastFive(values) {
  if (!Array.isArray(values) || values.length === 0) return '—';
  return values.map(value => value == null || (typeof value === 'string' && value.trim() === '')
    ? '?' : String(value)).join(' / ');
}

if (typeof module !== 'undefined' && module.exports) module.exports = { formatLastFive };
if (typeof window !== 'undefined') window.GridironDisplayFormat = { formatLastFive };
