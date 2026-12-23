# Investor portal

The portal lives at `/investors/`. It is plain HTML, CSS and JavaScript with no build step.
Accounts and data are in the Supabase project `equifi-investors`.

| Where | What |
| --- | --- |
| `investors/core/` | Accounts, investments, validation, formatting. No browser code, so a mobile app can share it. |
| `investors/core/admin-backend.js` | What admins can do. |
| `investors/screens/` | One object per screen: `load`, `render`, `mount`. |
| `investors/app.js` | Moves between screens and keeps track of who is signed in. |
| `investors/config.js` | Supabase address and publishable key. Empty both to run in preview mode. |
| `investors/lib/supabase.js` | `@supabase/supabase-js` 2.121.0, copied unchanged from npm (`dist/umd/supabase.js`). |
| `supabase/` | Database tables, access rules, example listings and tests of the rules. |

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

## Admin area

Admins see an **Admin** link at the top of the portal, which opens `/investors/#/admin/listings`. There they can:

- Add, edit, publish and delete listings, with a photo. New listings start as drafts.
- See every user's details, investments and reservations. Suspend or restore an account, and add or remove admins.
- Record purchases, sales, income and fees for an investor. Holdings and shares left are worked out from these records. No money moves.

Every action is checked by the database, so hiding the link is not what keeps others out. Changes are kept in the
`audit_log` table, which can be read only in the Supabase dashboard.

The first admin has to be added by hand, in Supabase's SQL Editor. After that, use **Make admin** in the portal:

```sql
insert into public.admins select id from auth.users where email = 'name@example.com';
```
