import { AppError, toAppError } from './errors.js';
import { createExampleBanks } from './example-banks.js';

// Database rows use snake_case; the app uses camelCase.
export const camel = (row) => Object.fromEntries(
  Object.entries(row).map(([key, value]) => [key.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), value]),
);
const PROFILE_COLUMNS = {
  fullName: 'full_name', phone: 'phone', state: 'state',
  accredited: 'accredited', goal: 'goal', notifyOfferings: 'notify_offerings',
};

/**
 * The real backend. Pass in a Supabase client, so that each platform can
 * choose its own session storage. preview-backend.js has the same methods.
 * @param client a client from @supabase/supabase-js
 * @param options.redirectTo where links in emails should open
 */
export function createSupabaseBackend(client, { redirectTo } = {}) {
  const run = async (request) => {
    let result;
    try { result = await request; } catch (error) { throw toAppError(error); }
    if (result.error) throw toAppError(result.error);
    return result.data;
  };
  const rows = async (request) => (await run(request)).map(camel);
  const toUser = (user) => (user ? { id: user.id, email: user.email } : null);
  const currentUser = async () => {
    const { session } = await run(client.auth.getSession());
    if (!session) throw new AppError('not_signed_in');
    return session.user;
  };

  return {
    isPreview: false,

    async getUser() {
      const { session } = await run(client.auth.getSession());
      return toUser(session?.user);
    },
    /** Calls back with the user, or null after signing out. Returns a function that stops it. */
    onUserChange(callback) {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        if (event !== 'INITIAL_SESSION') callback(toUser(session?.user));
      });
      return () => data.subscription.unsubscribe();
    },

    async signUp({ fullName, email, password }) {
      const data = await run(client.auth.signUp({
        email: email.trim(), password,
        options: { data: { full_name: fullName.trim() }, emailRedirectTo: redirectTo },
      }));
      return { needsConfirmation: !data.session };
    },
    async signIn({ email, password }) {
      await run(client.auth.signInWithPassword({ email: email.trim(), password }));
    },
    async signOut() {
      await run(client.auth.signOut({ scope: 'local' }));
    },
    async requestPasswordReset(email) {
      await run(client.auth.resetPasswordForEmail(email.trim(), { redirectTo }));
    },
    /** For someone who arrived from a reset link and so is already signed in. */
    async setNewPassword(password) {
      await run(client.auth.updateUser({ password }));
      await run(client.auth.signOut({ scope: 'others' }));
    },
    async changePassword({ currentPassword, newPassword }) {
      const { email } = await currentUser();
      await run(client.auth.signInWithPassword({ email, password: currentPassword }));
      await this.setNewPassword(newPassword);
    },
    async deleteAccount() {
      await run(client.rpc('delete_my_account'));
      await run(client.auth.signOut({ scope: 'local' }));
    },

    /** Decides whether to show the admin area. The database checks again on every admin action. */
    async isAdmin() {
      return Boolean(await run(client.rpc('is_admin')));
    },

    async getProfile() {
      const { id } = await currentUser();
      return camel(await run(client.from('profiles').select('*').eq('id', id).single()));
    },
    async updateProfile(changes) {
      const { id } = await currentUser();
      const patch = {};
      for (const [key, column] of Object.entries(PROFILE_COLUMNS)) {
        if (key in changes) patch[column] = changes[key];
      }
      return camel(await run(client.from('profiles').update(patch).eq('id', id).select('*').single()));
    },

    listOfferings: () => rows(client.from('offerings').select('*').order('created_at', { ascending: false })),
    async getOffering(id) {
      const data = await run(client.from('offerings').select('*').eq('id', id).maybeSingle());
      if (!data) throw new AppError('not_found');
      return camel(data);
    },

    async listSavedIds() {
      return (await run(client.from('watchlist').select('offering_id'))).map((r) => r.offering_id);
    },
    async setSaved(offeringId, saved) {
      if (saved) {
        const { error } = await client.from('watchlist').insert({ offering_id: offeringId });
        if (error && error.code !== '23505') throw toAppError(error); // 23505: already saved
      } else {
        await run(client.from('watchlist').delete().eq('offering_id', offeringId));
      }
    },

    listReservations: () => rows(client.from('reservations').select('*').order('created_at', { ascending: false })),
    async reserve(offeringId, shares) {
      return camel(await run(client.rpc('reserve_shares', { p_offering_id: offeringId, p_shares: shares })));
    },
    async cancelReservation(id) {
      await run(client.rpc('cancel_reservation', { p_reservation_id: id }));
    },

    listHoldings: () => rows(client.from('holdings').select('*')),
    listTransactions: () => rows(client.from('transactions').select('*').order('occurred_on', { ascending: false })),

    ...createExampleBanks(),
  };
}
