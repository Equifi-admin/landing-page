# Building the mobile app

The mobile app signs in to the same Supabase project, so investors use one account everywhere, and the
database enforces the same rules for both.

With React Native or Expo, import `portal/core/` directly. It has no browser code. Give it a Supabase client that
stores the session on the phone:

```js
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseBackend, withCache, validateSignIn, formatCents } from '../portal/core';

const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
});
AppState.addEventListener('change', (state) => (
  state === 'active' ? client.auth.startAutoRefresh() : client.auth.stopAutoRefresh()
));
export const backend = withCache(createSupabaseBackend(client, { redirectTo: 'equifi://auth' }));
```

Then `backend.signIn(...)`, `backend.listOfferings()`, `backend.reserve(id, shares)` and the rest work as they do on the web.
Errors are `AppError`s with a `code` and a message you can show as it is.

- **Screens:** each web screen has one job and loads its own data, so it maps to one native screen. The five tabs are the tab bar.
- **What to rewrite:** `ui.js`, `styles.css` and the `render` and `mount` parts of each screen.
- **Admin:** keep it on the web. The app doesn't need `admin-backend.js`.
- **Email links:** add `equifi://auth` to Redirect URLs in Supabase, and handle the link in the app.
- **Phone login:** show it when `backend.canTextCodes()` is true. `sendLoginCode` and `logInWithCode` log in;
  `sendPhoneCode` and `verifyPhone` add a number to an account. All take the number from `parsePhone(text)`.
- **App stores:** Apple requires account deletion inside the app. `backend.deleteAccount()` covers it.
- **Swift, Kotlin or Flutter:** use Supabase's own library for that language. Tables, access rules and the functions
  `reserve_shares`, `cancel_reservation` and `delete_my_account` are shared; only the code in `core/` would be rewritten.
