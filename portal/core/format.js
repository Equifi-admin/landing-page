/** Money is always whole cents, never a fraction of a dollar. */
export function formatCents(cents) {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD',
    minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** 450 basis points becomes "4.5%". */
export function formatPercent(bps) {
  return `${Number((bps / 100).toFixed(2))}%`;
}

/** Accepts "2026-12-23" (a calendar day) or a full timestamp. */
export function formatDate(value) {
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: 'short', day: 'numeric',
    ...(dayOnly ? { timeZone: 'UTC' } : {}),
  }).format(new Date(value));
}

export function formatTerm(months) {
  if (!months) return 'Open-ended';
  if (months % 12) return `${months} months`;
  return months === 12 ? '1 year' : `${months / 12} years`;
}
