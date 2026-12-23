// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AppError, toAppError, formatCents, formatDate, formatTerm, formatPercent, validateSignUp, validatePassword,
  validateShares, filterOfferings, fundedPercent, canReserve, summarize, buildActivity, createPreviewBackend,
  createSupabaseBackend, withCache, parseDollars, parsePhone, formatPhone, validateCode, validateOffering, validateTransaction,
} from '../portal/core/index.js';
import { sampleOfferings } from '../portal/core/sample-offerings.js';

const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); } };
};
const person = { fullName: 'Ana Diaz', email: 'Ana@Example.com', password: 'correct horse', agree: true };
const code = (expected) => (error) => error instanceof AppError && error.code === expected;

test('formats money, dates and terms', () => {
  assert.equal(formatCents(123456), '$1,234.56');
  assert.equal(formatCents(100000), '$1,000');
  assert.equal(formatPercent(450), '4.5%');
  assert.equal(formatDate('2026-01-01'), 'Jan 1, 2026');
  assert.equal(formatTerm(12), '1 year');
  assert.equal(formatTerm(18), '18 months');
});

test('checks sign-up details', () => {
  assert.deepEqual(validateSignUp(person), {});
  assert.deepEqual(Object.keys(validateSignUp({})).sort(), ['agree', 'email', 'fullName', 'password']);
  assert.ok(validatePassword('é'.repeat(40)).password, 'more than 72 bytes is refused');
});

test('checks share amounts', () => {
  const offering = { totalShares: 10, reservedShares: 4, minShares: 2 };
  assert.deepEqual(validateShares(6, offering), {});
  for (const bad of [1, 7, 2.5, NaN]) assert.ok(validateShares(bad, offering).shares);
});

test('searches, filters and sorts offerings', () => {
  assert.equal(filterOfferings(sampleOfferings, { search: 'LOAN texas' }).length, 1);
  assert.equal(filterOfferings(sampleOfferings, { kind: 'debt' }).length, 2);
  assert.equal(filterOfferings(sampleOfferings, { savedIds: [] }).length, 0);
  assert.equal(filterOfferings(sampleOfferings, { sort: 'price' })[0].sharePriceCents, 1000);
  assert.equal(fundedPercent({ reservedShares: 999, totalShares: 1000 }), 99, 'never rounds up to 100%');
});

test('example listings can be reserved only in preview mode', () => {
  assert.equal(canReserve(sampleOfferings[0]), false);
  assert.equal(canReserve(sampleOfferings[0], { preview: true }), true);
});

test('turns backend errors into messages', () => {
  assert.equal(toAppError({ code: 'P0001', message: 'not_enough_shares' }).code, 'not_enough_shares');
  assert.equal(toAppError({ code: 'otp_expired' }).code, 'link_expired');
  assert.equal(toAppError(new TypeError('Failed to fetch')).code, 'network');
  assert.equal(toAppError({ message: 'relation "secret" broke' }).message, new AppError('unknown').message);
});

test('preview accounts: sign up, reserve, cancel, log out, log in, delete', async () => {
  const backend = createPreviewBackend(memory());
  await backend.signUp(person);
  await assert.rejects(backend.signUp(person), code('user_already_exists'));

  const [house] = await backend.listOfferings();
  const reservation = await backend.reserve(house.id, 5);
  await assert.rejects(backend.reserve(house.id, 5), code('already_reserved'));
  assert.equal((await backend.getOffering(house.id)).reservedShares, house.reservedShares + 5);
  await backend.cancelReservation(reservation.id);
  assert.equal((await backend.getOffering(house.id)).reservedShares, house.reservedShares);

  await backend.toggleExamplePortfolio();
  const data = {
    holdings: await backend.listHoldings(), transactions: await backend.listTransactions(),
    reservations: await backend.listReservations(),
  };
  assert.equal(summarize(data).investedCents, 180000);
  assert.equal(summarize(data).reservedCents, 0);
  assert.deepEqual(buildActivity(data).slice(0, 2).map((i) => i.kind).sort(), ['cancelled', 'reserved']);
  await assert.rejects(backend.deleteAccount(), code('account_has_investments'));
  await backend.toggleExamplePortfolio();

  await backend.signOut();
  await assert.rejects(backend.getProfile(), code('not_signed_in'));
  await assert.rejects(backend.signIn({ ...person, password: 'wrong' }), code('invalid_credentials'));
  await backend.signIn(person);
  await backend.deleteAccount();
  await assert.rejects(backend.signIn(person), code('invalid_credentials'));
});

test('the example bank connects once, disconnects, and is not shared', async () => {
  const backend = createPreviewBackend(memory());
  await backend.connectBank();
  await backend.connectBank();
  const banks = await backend.listBanks();
  assert.equal(banks.length, 1);
  assert.deepEqual(await createPreviewBackend(memory()).listBanks(), []);
  await backend.disconnectBank(banks[0].id);
  assert.deepEqual(await backend.listBanks(), []);
});

test('reads phone numbers', () => {
  for (const text of ['305 555 0100', '(305) 555-0100', '1-305-555-0100', '+1 305.555.0100']) {
    assert.equal(parsePhone(text), '+13055550100');
  }
  assert.equal(parsePhone('+44 20 7946 0958'), '+442079460958');
  for (const bad of ['', null, '555 0100', '105 555 0100', '+1 555', '305 555 0100 x2', '305-555-01000']) assert.equal(parsePhone(bad), null);
  assert.deepEqual(validateCode('12345678'), {});
  for (const bad of ['123456', '123456789', '1234567a', '']) assert.ok(validateCode(bad).code);
  assert.equal(formatPhone('+13055550100'), '(305) 555-0100');
  assert.equal(formatPhone('+442079460958'), '+442079460958');
});

test('preview phone: verify, log in with a code, remove', async () => {
  const backend = createPreviewBackend(memory());
  const phone = '+13055550100';
  await backend.signUp(person);
  await assert.rejects(backend.verifyPhone({ phone, code: '00000000' }), code('bad_code'));
  await backend.verifyPhone({ phone, code: '12345678' });
  assert.equal((await backend.getUser()).phone, phone);
  await backend.signOut();
  await backend.logInWithCode({ phone, code: '12345678' });
  await backend.removePhone();
  await backend.signOut();
  await assert.rejects(backend.logInWithCode({ phone, code: '12345678' }), code('bad_code'));
});

test('both backends offer the same methods', () => {
  const real = Object.keys(createSupabaseBackend({}));
  const preview = Object.keys(createPreviewBackend(memory())).filter((name) => name !== 'toggleExamplePortfolio');
  assert.deepEqual(preview.sort(), real.sort());
});

test('the database seed matches the sample listings', () => {
  const seed = readFileSync(new URL('../supabase/seed.sql', import.meta.url), 'utf8');
  for (const o of sampleOfferings) {
    assert.ok(seed.includes(`'${o.id}', '${o.name}'`), o.name);
    assert.ok(seed.includes(`${o.sharePriceCents}, ${o.totalShares}, ${o.reservedShares}, ${o.minShares}`), o.name);
  }
});

test('reads amounts of money without rounding errors', () => {
  assert.equal(parseDollars('$1,250.50'), 125050);
  assert.equal(parseDollars('19.9'), 1990);
  assert.equal(parseDollars('0.29'), 29);
  for (const bad of ['', '-5', '1.234', 'ten', null]) assert.equal(parseDollars(bad), null);
});

test('checks listings and records before saving', () => {
  const [house] = sampleOfferings;
  assert.deepEqual(validateOffering(house), {});
  assert.deepEqual(validateOffering({ ...house, targetYieldBps: null, termMonths: null }), {});
  assert.deepEqual(Object.keys(validateOffering({ ...house, name: '', minShares: 99999, targetYieldBps: NaN })), ['name', 'minShares', 'targetYield']);
  const record = { offeringId: 'x', kind: 'distribution', amountCents: 100, shares: null, occurredOn: '2026-12-01' };
  assert.deepEqual(validateTransaction(record), {});
  assert.ok(validateTransaction({ ...record, kind: 'purchase' }).shares);
});

test('remembers reads until something changes', async () => {
  let reads = 0;
  let fail = false;
  const backend = withCache({
    listOfferings: async () => { reads += 1; if (fail) throw new AppError('network'); return [reads]; },
    reserve: async () => { throw new AppError('not_enough_shares'); },
    onUserChange() {},
  }, { maxAgeMs: 50 });
  await Promise.all([backend.listOfferings(), backend.listOfferings()]);
  assert.equal(reads, 1, 'shares one request');
  await assert.rejects(backend.reserve('x', 1));
  assert.deepEqual(await backend.listOfferings(), [2], 'a change clears it, even a refused one');
  await new Promise((resolve) => { setTimeout(resolve, 60); });
  fail = true;
  await assert.rejects(backend.listOfferings(), code('network'));
  fail = false;
  assert.deepEqual(await backend.listOfferings(), [4], 'errors are not remembered');
});
