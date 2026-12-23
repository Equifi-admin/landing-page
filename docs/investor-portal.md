# Investor portal

The portal lives at `/investors/`. It is plain HTML, CSS and JavaScript with no build step.
Accounts and data are in the Supabase project `equifi-investors`.

| Where | What |
| --- | --- |
| `investors/core/` | Accounts, investments, validation, formatting. No browser code, so a mobile app can share it. |
| `investors/screens/` | One object per screen: `load`, `render`, `mount`. |
| `investors/app.js` | Moves between screens and keeps track of who is signed in. |
| `investors/config.js` | Supabase address and publishable key. Empty both to run in preview mode. |
| `investors/lib/supabase.js` | `@supabase/supabase-js` 2.121.0, copied unchanged from npm (`dist/umd/supabase.js`). |
| `supabase/` | Database tables, access rules, example listings and a test of the rules. |

Try it: `python3 -m http.server` in the repository, then open `http://localhost:8000/investors/`.
Test it: `node --test`

## Before real investors can sign up

1. **Site address.** In Supabase, open Authentication > URL Configuration. Set the Site URL to
   `https://www.equifi.info/investors/` and add the same address under Redirect URLs. Email links go nowhere useful until this is done.
2. **Email sending.** Supabase's built-in email reaches only members of your Supabase team, about two messages an hour.
   Add your own sender under Authentication > Emails > SMTP Settings.
3. **Password rules.** Under Authentication > Sign In / Providers > Email, set the minimum password length to 10 to match the app.
4. **Privacy policy.** It must cover accounts, phone, state, accredited status and Supabase as a processor.
5. **Legal review.** Reservations are requests with no payment, but asking for interest in a security can still be regulated.
6. Remove the `noindex` line in `investors/index.html` and link to the portal from the homepage.

## Everyday jobs in Supabase

- **Add a listing:** Table Editor > `offerings` > Insert. Money is in cents and yields are in basis points (450 is 4.5%).
  Keep `status` as `draft` until it is ready, then `coming_soon` or `open`.
- **Remove the examples:** delete the rows where `is_sample` is true.
- **Record an investment or payment:** add rows to `holdings` and `transactions`. Investors can read these but never change them.
