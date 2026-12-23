// Both values are safe to publish: the database rules decide who can read what.
// Find them in Supabase under Project Settings > API Keys. Use the key that
// starts with "sb_publishable_". Never put a secret or service_role key here.
//
// If you empty them the portal runs in preview mode: accounts are stored
// only in the visitor's own browser, and every page says so.
export const config = {
  supabaseUrl: 'https://fnznkidxagyaqrnnbnxx.supabase.co',
  supabaseKey: 'sb_publishable_Ai4d2adq5VKNOaSLBIVGdA_5N0VQ2i5',
};
