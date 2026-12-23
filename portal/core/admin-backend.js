import { toAppError } from './errors.js';
import { camel } from './supabase-backend.js';

const OFFERING_COLUMNS = {
  name: 'name', location: 'location', kind: 'kind', propertyType: 'property_type', summary: 'summary',
  description: 'description', imageUrl: 'image_url', sharePriceCents: 'share_price_cents',
  totalShares: 'total_shares', minShares: 'min_shares', targetYieldBps: 'target_yield_bps',
  termMonths: 'term_months', status: 'status', isSample: 'is_sample',
};

const PAGE_SIZE = 50;

/**
 * What admins can do. Every call is refused by the database unless the
 * signed-in user is in the admins table.
 * @param client the same Supabase client as createSupabaseBackend
 */
export function createAdminBackend(client) {
  const unwrap = async (request) => {
    let result;
    try { result = await request; } catch (error) { throw toAppError(error); }
    if (result.error) throw toAppError(result.error);
    return result.data;
  };
  const call = (name, values) => unwrap(client.rpc(name, values));

  return {
    async listOfferings() { return (await call('admin_list_offerings')).map(camel); },
    /** Pass id as null to add a new listing. */
    async saveOffering(id, offering) {
      const details = Object.fromEntries(
        Object.entries(OFFERING_COLUMNS).map(([key, column]) => [column, offering[key]]),
      );
      return camel(await call('admin_save_offering', { p_id: id, p_details: details }));
    },
    deleteOffering: (id) => call('admin_delete_offering', { p_id: id }),
    /** `file` is a File or Blob. Returns the photo's public address. */
    async uploadPhoto(file) {
      const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
      const bucket = client.storage.from('offering-photos');
      const path = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${extension}`;
      await unwrap(bucket.upload(path, file, { contentType: file.type, cacheControl: '31536000' }));
      return bucket.getPublicUrl(path).data.publicUrl;
    },

    /** Newest first, 50 at a time. Pass how many you already have as `offset`. */
    async listUsers({ search = '', offset = 0 } = {}) {
      const users = await call('admin_list_users', { p_search: search, p_limit: PAGE_SIZE + 1, p_offset: offset });
      return { users: users.slice(0, PAGE_SIZE).map(camel), hasMore: users.length > PAGE_SIZE };
    },
    async getUser(id) {
      const data = await call('admin_get_user', { p_id: id });
      return {
        user: camel(data.user),
        holdings: data.holdings.map(camel),
        reservations: data.reservations.map(camel),
        transactions: data.transactions.map(camel),
      };
    },
    setSuspended: (userId, suspended) => call('admin_set_suspended', { p_user_id: userId, p_suspended: suspended }),
    setAdmin: (userId, admin) => call('admin_set_admin', { p_user_id: userId, p_admin: admin }),

    /** Purchases and sales also update the investor's holding and the shares left. */
    addTransaction: ({ userId, offeringId, kind, amountCents, shares, occurredOn }) => call('admin_add_transaction', {
      p_user_id: userId, p_offering_id: offeringId, p_kind: kind,
      p_amount_cents: amountCents, p_shares: shares, p_occurred_on: occurredOn,
    }),
    deleteTransaction: (id) => call('admin_delete_transaction', { p_id: id }),
  };
}
