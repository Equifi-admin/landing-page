import { AppError } from './errors.js';
import { createExampleBanks } from './example-banks.js';
import { sampleOfferings } from './sample-offerings.js';
import { availableShares } from './portfolio.js';

const KEY = 'equifi-preview';
const PREVIEW_CODE = '12345678';
const uuid = () => globalThis.crypto.randomUUID();
const copy = (value) => JSON.parse(JSON.stringify(value));

async function hashPassword(password, salt) {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations: 100000 }, key, 256,
  );
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Stands in for the real backend until Supabase is connected. Same methods,
 * but everything stays in the storage you pass in and nothing is sent anywhere.
 * @param storage anything with getItem and setItem, such as localStorage
 */
export function createPreviewBackend(storage) {
  const listeners = new Set();
  const load = async () => JSON.parse((await storage.getItem(KEY)) || 'null') || { accounts: [], userId: null };
  const save = (db) => storage.setItem(KEY, JSON.stringify(db));
  const toUser = (account) => (account ? { id: account.id, email: account.email, phone: account.phone || null } : null);
  const announce = (account) => listeners.forEach((listener) => listener(toUser(account)));

  /** Loads the signed-in account, lets `change` edit it, then saves. */
  const withAccount = async (change) => {
    const db = await load();
    const account = db.accounts.find((a) => a.id === db.userId);
    if (!account) throw new AppError('not_signed_in');
    const result = await change(account, db);
    await save(db);
    return result === undefined ? undefined : copy(result);
  };
  /** Sample listings plus whatever this account has reserved. */
  const offeringsFor = (account) => sampleOfferings.map((offering) => ({
    ...offering,
    reservedShares: offering.reservedShares + account.reservations
      .filter((r) => r.offeringId === offering.id && r.status === 'active')
      .reduce((sum, r) => sum + r.shares, 0),
  }));
  const findOffering = (account, id) => {
    const offering = offeringsFor(account).find((o) => o.id === id);
    if (!offering) throw new AppError('not_found');
    return offering;
  };

  return {
    isPreview: true,

    async getUser() {
      const db = await load();
      return toUser(db.accounts.find((a) => a.id === db.userId));
    },
    onUserChange(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },

    async signUp({ fullName, email, password }) {
      const db = await load();
      const address = email.trim().toLowerCase();
      if (db.accounts.some((a) => a.email === address)) throw new AppError('user_already_exists');
      const salt = uuid();
      const account = {
        id: uuid(), email: address, salt, passwordHash: await hashPassword(password, salt),
        profile: {
          fullName: fullName.trim(), phone: '', state: '', accredited: 'unknown', goal: '',
          notifyOfferings: false, createdAt: new Date().toISOString(),
        },
        savedIds: [], reservations: [], holdings: [], transactions: [],
      };
      db.accounts.push(account);
      db.userId = account.id;
      await save(db);
      announce(account);
      return { needsConfirmation: false };
    },
    async signIn({ email, password }) {
      const db = await load();
      const account = db.accounts.find((a) => a.email === email.trim().toLowerCase());
      if (!account || account.passwordHash !== await hashPassword(password, account.salt)) {
        throw new AppError('invalid_credentials');
      }
      db.userId = account.id;
      await save(db);
      announce(account);
    },
    async canTextCodes() { return true; },
    async sendLoginCode() { /* No texts in preview mode. The code is always 12345678. */ },
    async logInWithCode({ phone, code }) {
      const db = await load();
      const account = db.accounts.find((a) => a.phone === phone);
      if (!account || code !== PREVIEW_CODE) throw new AppError('bad_code');
      db.userId = account.id;
      await save(db);
      announce(account);
    },
    sendPhoneCode: (phone) => withAccount((account, db) => {
      if (db.accounts.some((a) => a !== account && a.phone === phone)) throw new AppError('phone_in_use');
    }),
    verifyPhone: ({ phone, code }) => withAccount((account) => {
      if (code !== PREVIEW_CODE) throw new AppError('bad_code');
      account.phone = phone;
      account.profile.phone = phone;
    }),
    removePhone: () => withAccount((account) => {
      account.phone = null;
      account.profile.phone = '';
    }),
    async signOut() {
      const db = await load();
      db.userId = null;
      await save(db);
      announce(null);
    },
    async requestPasswordReset() { /* Preview mode has no email. The screen says so. */ },
    setNewPassword: (password) => withAccount(async (account) => {
      account.passwordHash = await hashPassword(password, account.salt);
    }),
    changePassword: ({ currentPassword, newPassword }) => withAccount(async (account) => {
      if (account.passwordHash !== await hashPassword(currentPassword, account.salt)) {
        throw new AppError('invalid_credentials');
      }
      account.passwordHash = await hashPassword(newPassword, account.salt);
    }),
    async deleteAccount() {
      await withAccount((account, db) => {
        if (account.holdings.length || account.transactions.length) throw new AppError('account_has_investments');
        db.accounts = db.accounts.filter((a) => a !== account);
        db.userId = null;
      });
      announce(null);
    },

    async isAdmin() { return false; },

    getProfile: () => withAccount((account) => account.profile),
    updateProfile: (changes) => withAccount((account) => Object.assign(account.profile, changes)),

    listOfferings: () => withAccount((account) => offeringsFor(account)),
    getOffering: (id) => withAccount((account) => findOffering(account, id)),

    listSavedIds: () => withAccount((account) => account.savedIds),
    setSaved: (offeringId, saved) => withAccount((account) => {
      account.savedIds = account.savedIds.filter((id) => id !== offeringId);
      if (saved) account.savedIds.push(offeringId);
    }),

    listReservations: () => withAccount((account) => account.reservations),
    reserve: (offeringId, shares) => withAccount((account) => {
      const offering = findOffering(account, offeringId);
      if (offering.status !== 'open') throw new AppError('offering_not_open');
      if (!Number.isInteger(shares) || shares < offering.minShares) throw new AppError('below_minimum');
      if (shares > availableShares(offering)) throw new AppError('not_enough_shares');
      if (account.reservations.some((r) => r.offeringId === offeringId && r.status === 'active')) {
        throw new AppError('already_reserved');
      }
      const reservation = {
        id: uuid(), offeringId, shares, sharePriceCents: offering.sharePriceCents,
        status: 'active', createdAt: new Date().toISOString(), cancelledAt: null,
      };
      account.reservations.unshift(reservation);
      return reservation;
    }),
    cancelReservation: (id) => withAccount((account) => {
      const reservation = account.reservations.find((r) => r.id === id && r.status === 'active');
      if (!reservation) throw new AppError('reservation_not_found');
      reservation.status = 'cancelled';
      reservation.cancelledAt = new Date().toISOString();
    }),

    listHoldings: () => withAccount((account) => account.holdings),
    listTransactions: () => withAccount((account) => account.transactions),

    ...createExampleBanks(),

    /** Preview only: fills or clears the portfolio, to show both states. */
    toggleExamplePortfolio: () => withAccount((account) => {
      if (account.holdings.length) {
        account.holdings = [];
        account.transactions = [];
        return;
      }
      const [house, duplex, loan] = sampleOfferings;
      account.holdings = [
        { offeringId: house.id, shares: 25, costCents: 100000 },
        { offeringId: duplex.id, shares: 20, costCents: 50000 },
        { offeringId: loan.id, shares: 30, costCents: 30000 },
      ];
      const entry = (offering, kind, amountCents, occurredOn) => ({
        id: uuid(), offeringId: offering.id, kind, amountCents, occurredOn,
      });
      account.transactions = [
        entry(house, 'distribution', 333, '2026-12-15'),
        entry(loan, 'distribution', 175, '2026-12-15'),
        entry(house, 'distribution', 333, '2026-11-16'),
        entry(loan, 'purchase', 30000, '2026-11-10'),
        entry(duplex, 'purchase', 50000, '2026-11-02'),
        entry(house, 'purchase', 100000, '2026-10-05'),
      ];
    }),
  };
}
