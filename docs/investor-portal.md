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

## Phone numbers

People verify a phone number in their profile. After that, they can log in with a texted code. Accounts still start
with an email. The portal shows all of this only while phone login is on in Supabase, so it can be switched on or off there:

1. Open an account with a text message provider that Supabase supports. Twilio Verify is the simplest for US numbers: you don't
   buy a number or register with phone carriers. In December 2026 it cost $0.05 per accepted code plus $0.0083 per text.
2. In Supabase, open Authentication > Sign In / Providers > Phone. Switch it on, enter the provider's details, and keep
   **Enable phone confirmations** on. The portal ignores phone login when confirmations are off. In the Twilio Verify
   service, keep the code length at 8, or change `CODE_LENGTH` in `portal/core/validation.js` to match.
3. Under Authentication > Rate Limits, set how many texts an hour you're willing to pay for.

To try it before you have a provider, enter any text as the provider's details and add a test number under **Test Phone Numbers
and OTPs**, such as `13055550100=` and eight digits. Nothing is sent to it. Anyone who knows the number and code can log in to
the account that verified it, so choose an unusual code, set an early end date, and never verify it on an admin account.

A phone number can be stolen by moving it to another SIM card, so admins should keep using a password only.

## Bank accounts

The screens under Profile are ready, but no provider is connected. Investors see "coming soon". Admins can click through
with a made-up bank, which is kept only until the page reloads. To go live:

1. Choose a provider, such as Plaid, and replace the methods from `portal/core/example-banks.js` in `supabase-backend.js`.
   Keys and access tokens belong on a server, such as a Supabase Edge Function, never in the browser.
2. In `portal/screens/banks.js`, open the provider's window where the example dialog is, and remove `canTry` and the "Example" label.
3. Allow the provider's addresses in the Content Security Policy, and cover bank data in the privacy policy.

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
