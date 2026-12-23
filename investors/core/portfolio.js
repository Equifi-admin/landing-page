export function availableShares(offering) {
  return Math.max(0, offering.totalShares - offering.reservedShares);
}

export function fundedPercent(offering) {
  return Math.floor((offering.reservedShares / offering.totalShares) * 100);
}

/** Example listings can be reserved only in preview mode, where nothing is real. */
export function canReserve(offering, { preview = false } = {}) {
  return offering.status === 'open' && availableShares(offering) >= offering.minShares
    && (preview || !offering.isSample);
}

export function filterOfferings(offerings, { search = '', kind = 'all', savedIds = null, sort = 'newest' } = {}) {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const order = {
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    price: (a, b) => a.sharePriceCents - b.sharePriceCents,
    yield: (a, b) => (b.targetYieldBps ?? -1) - (a.targetYieldBps ?? -1),
  };
  return offerings
    .filter((o) => kind === 'all' || o.kind === kind)
    .filter((o) => !savedIds || savedIds.includes(o.id))
    .filter((o) => {
      const text = `${o.name} ${o.location} ${o.propertyType}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort(order[sort] || order.newest);
}

/** Headline numbers. Uses recorded amounts only: no estimated values or returns. */
export function summarize({ holdings, transactions, reservations }) {
  const total = (rows, pick) => rows.reduce((sum, row) => sum + pick(row), 0);
  const active = reservations.filter((r) => r.status === 'active');
  return {
    investedCents: total(holdings, (h) => h.costCents),
    distributionsCents: total(transactions.filter((t) => t.kind === 'distribution'), (t) => t.amountCents),
    reservedCents: total(active, (r) => r.shares * r.sharePriceCents),
    holdingsCount: holdings.length,
    reservationsCount: active.length,
  };
}

/** One list, newest first, of money movements and reservation changes. */
export function buildActivity({ transactions, reservations }) {
  const items = transactions.map((t) => ({
    id: t.id, kind: t.kind, date: t.occurredOn, offeringId: t.offeringId, amountCents: t.amountCents,
    shares: t.shares,
  }));
  for (const r of reservations) {
    const base = { offeringId: r.offeringId, amountCents: r.shares * r.sharePriceCents, shares: r.shares };
    items.push({ ...base, id: `${r.id}-reserved`, kind: 'reserved', date: r.createdAt });
    if (r.cancelledAt) items.push({ ...base, id: `${r.id}-cancelled`, kind: 'cancelled', date: r.cancelledAt });
  }
  return items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}
