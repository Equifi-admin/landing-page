/**
 * Stands in for bank connections until a provider is chosen. It holds one made-up
 * bank in memory, so it is gone after a reload, and nothing is sent anywhere.
 * To go live, replace these three methods in supabase-backend.js.
 */
export function createExampleBanks() {
  let banks = [];
  return {
    /** Each has: id, name, accounts [{ name, lastDigits }]. */
    async listBanks() { return banks; },
    async connectBank() {
      const accounts = [{ name: 'Checking', lastDigits: '0000' }, { name: 'Savings', lastDigits: '1111' }];
      banks = [{ id: 'example', name: 'Example Bank', accounts }];
    },
    async disconnectBank(id) { banks = banks.filter((bank) => bank.id !== id); },
  };
}
