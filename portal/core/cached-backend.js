const READS = ['getProfile', 'listOfferings', 'getOffering', 'listSavedIds', 'listReservations', 'listHoldings', 'listTransactions', 'listBanks'];
const NEITHER = ['getUser', 'isAdmin', 'onUserChange', 'canTextCodes'];

/**
 * Remembers what a backend returned for a short time, so moving between
 * screens doesn't ask for the same data again. Any change made through this
 * backend, or a different user, clears it. Treat the results as read-only.
 */
export function withCache(backend, { maxAgeMs = 30000 } = {}) {
  const saved = new Map();
  const clearCache = () => saved.clear();
  const wrapped = { ...backend, clearCache };

  for (const [name, method] of Object.entries(backend)) {
    if (typeof method !== 'function' || NEITHER.includes(name)) continue;
    if (READS.includes(name)) {
      wrapped[name] = (...args) => {
        const key = JSON.stringify([name, ...args]);
        const entry = saved.get(key);
        if (entry && Date.now() - entry.at < maxAgeMs) return entry.result;
        const result = backend[name](...args);
        saved.set(key, { at: Date.now(), result });
        result.catch(() => { if (saved.get(key)?.result === result) saved.delete(key); });
        return result;
      };
    } else {
      wrapped[name] = async (...args) => {
        try {
          return await backend[name](...args);
        } finally {
          clearCache();
        }
      };
    }
  }
  backend.onUserChange(clearCache);
  return wrapped;
}
