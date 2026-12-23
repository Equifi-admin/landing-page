// Invented listings that show how the portal works. The app labels each one
// "Example". supabase/seed.sql holds the same list for the real database.
const sample = (n, fields) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  imageUrl: null, status: 'open', isSample: true,
  createdAt: `2026-12-0${n}T12:00:00Z`,
  ...fields,
});

export const sampleOfferings = [
  sample(1, {
    name: 'Example rental house', location: 'Florida', kind: 'equity', propertyType: 'Single-family',
    summary: 'A three-bedroom house rented to one household.',
    description: 'Investors would own shares in the company that holds the house. Rent left after costs would be shared out, and a sale would return any gain or loss.',
    sharePriceCents: 4000, totalShares: 10000, reservedShares: 6200, minShares: 2, targetYieldBps: 400, termMonths: 60,
  }),
  sample(2, {
    name: 'Example duplex', location: 'Georgia', kind: 'equity', propertyType: 'Multifamily',
    summary: 'Two rented homes in one building.',
    description: 'With two tenants, one vacancy would not stop all of the income. Investors would share net rent and any gain or loss on sale.',
    sharePriceCents: 2500, totalShares: 18000, reservedShares: 3100, minShares: 2, targetYieldBps: 450, termMonths: 84,
  }),
  sample(3, {
    name: 'Example renovation loan', location: 'Texas', kind: 'debt', propertyType: 'Single-family',
    summary: 'A short loan secured by a house under renovation.',
    description: 'Investors would fund part of a loan and receive interest while it is outstanding. If the borrower did not repay, recovery would depend on the value of the house.',
    sharePriceCents: 1000, totalShares: 24000, reservedShares: 19800, minShares: 5, targetYieldBps: 700, termMonths: 12,
  }),
  sample(4, {
    name: 'Example neighborhood shops', location: 'North Carolina', kind: 'equity', propertyType: 'Retail',
    summary: 'A small row of shops leased to local businesses.',
    description: 'Commercial leases usually run longer than home leases, but an empty shop can take longer to fill. Investors would share net rent and any gain or loss on sale.',
    sharePriceCents: 5000, totalShares: 30000, reservedShares: 0, minShares: 1, targetYieldBps: 550, termMonths: 96, status: 'coming_soon',
  }),
  sample(5, {
    name: 'Example apartment loan', location: 'Arizona', kind: 'debt', propertyType: 'Multifamily',
    summary: 'A loan secured by a small apartment building.',
    description: 'Investors would receive interest for a fixed term. The loan is fully reserved, so this shows how a closed listing looks.',
    sharePriceCents: 2000, totalShares: 40000, reservedShares: 40000, minShares: 3, targetYieldBps: 625, termMonths: 36, status: 'closed',
  }),
];
