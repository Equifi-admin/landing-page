# Investor portal

The portal's code is in `portal/`. `npm run build` turns it into the three files in `investors/`, which visitors load from
`/investors/`. Edit `portal/` only, then build and commit both. Accounts and data are in the Supabase project `equifi-investors`.

| Where | What |
| --- | --- |
| `portal/core/` | Accounts, investments, validation, formatting. No browser code, so a mobile app can share it. |
| `portal/core/cached-backend.js` | Reuses data for 30 seconds, so moving between pages is instant. |
| `portal/core/admin-backend.js` | What admins can do. |
| `portal/screens/` | One object per screen: `load`, `render`, `mount`. |
| `portal/app.js` | Moves between screens, keeps track of who is signed in, and picks up new versions. |
| `portal/config.js` | Supabase address and publishable key. Empty both to run in preview mode. |
| `portal/build.mjs` | The build. It leaves out the live-updates part of the Supabase library, which isn't used. |
| `supabase/` | Database tables, access rules, example listings and tests of the rules. |

```
npm install
npm run build
npm test                  # also checks that investors/ is up to date
python3 -m http.server    # then open http://localhost:8000/investors/
```

## Before real investors can sign up

1. **Site address.** In Supabase, open Authentication > URL Configuration. Set the Site URL to
   `https://www.equifi.info/investors/` and add the same address under Redirect URLs. Email links go nowhere useful until this is done.
2. **Email sending.** Supabase's built-in email reaches only members of your Supabase team, about two messages an hour.
   Add your own sender under Authentication > Emails > SMTP Settings.
3. **Password rules.** Under Authentication > Sign In / Providers > Email, set the minimum password length to 10 to match the app.
4. **Privacy policy.** It must cover accounts, phone, state, accredited status and Supabase as a processor.
5. **Legal review.** Reservations are requests with no payment, but asking for interest in a security can still be regulated.
6. Remove the `noindex` line in `portal/index.html`, build, and link to the portal from the homepage.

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
