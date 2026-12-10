# Contractor invoice portal

One shared app that lets each contractor (starting with Abilene Outdoor Solutions) send invoices
and get paid into **their own** Stripe account. It follows the build order in the
"Invoice payments build plan for contractor websites" doc. The contractor's website stays a static
site; this app holds the secret keys and receives Stripe's notices.

**Status: Stripe test mode only.** The app refuses `sk_live_` / `rk_live_` keys and rejects
live-mode webhook events. Email defaults to `EMAIL_MODE=log`, so nothing is delivered unless you
set `EMAIL_MODE=resend`. No texting code exists yet.

## What's built (plan steps 1 and 3–8)

| Step | What it covers |
| --- | --- |
| 1. Project and database | Next.js 16 + TypeScript, PostgreSQL schema from the plan's data model (`db/migrations`), row-level security on every tenant table, one-time email sign-in links |
| 3. Invoices | Create, edit, number (per contractor, from 1001), void and duplicate; line items, tax rate, due date, note; customers with text-consent records |
| 4. Payment page | `/i/<code>`: branded, no login, the long random code is the only key. "Pay by bank (recommended)" first, "Pay by card" only if allowed. Each button creates a Checkout session **on the contractor's account** (direct charge) for the exact amount due |
| 5. Stripe notices | `/api/stripe/webhook`: signature check, each event id processed once, connected account must own the invoice. Handles completed checkouts, delayed bank payments that succeed or fail, refunds, disputes and `account.updated` |
| 6. Email | Invoice, reminder, receipt (with PDF) and owner notices through Resend, written in React Email. Daily reminder job: one on the due date, one 3 days later |
| 7. Manual payments | "Other ways to pay" note on the payment page; "Mark paid" for checks, Zelle and cash |
| 8. Owner dashboard | Totals (outstanding, paid this month, overdue), status filters, search, reminders, copy link, refunds, link to the owner's Stripe Dashboard |

Money is stored as integer cents everywhere. "Overdue" is worked out from the due date rather than stored.

## Not built yet, and why

| Step | Waiting on |
| --- | --- |
| 2. Stripe Connect onboarding | **Whether the Abilene owner already has a Stripe account.** A new account uses Accounts v2; connecting an existing one needs the older OAuth flow (Accounts v1). Until then, `npm run contractor:set-stripe-account` links a test connected account by hand |
| 9. First live test | Deliberately stopped before live keys and real charges |
| 10. Texting | **Whether the business has an EIN** (Low Volume Standard vs Sole Proprietor registration). Customer consent is already recorded |
| 11. Your billing | Comes after the live test, and depends on the v1/v2 answer above |
| 12. Cancellation | Comes after the live test. Sessions and payment links already stop working for a contractor whose status is `cancelled` |

## Run it locally

```bash
cd portal
npm install
cp .env.example .env.local          # fill in SESSION_SECRET; keep Stripe keys test-mode
npm run db:migrate
OWNER_EMAIL=you@example.com npm run db:seed
npm run dev
```

Sign in at http://localhost:3000/login. With `EMAIL_MODE=log`, the sign-in link (and every other
email) appears in the terminal and at http://localhost:3000/dev/outbox, which only exists outside production.

To take test payments you need a Stripe **test** secret key, a test connected account with ACH
Direct Debit switched on, and a Connect webhook:

```bash
npm run contractor:set-stripe-account -- abilene-outdoor-solutions acct_...
stripe listen --forward-connect-to localhost:3000/api/stripe/webhook   # prints the whsec_ for .env.local
```

Checkout uses `allowed_payment_method_types`, which in the current Stripe API filters the payment
methods switched on for the connected account. So **ACH Direct Debit must be enabled in the
contractor's Stripe payment method settings**, or the bank button won't offer it.

## Tests

```bash
npm test          # needs a PostgreSQL you can drop and recreate; set TEST_DATABASE_URL
npm run typecheck
npm run build
```

The tests run against real PostgreSQL. They cover money math, row-level security isolation
(including a tenant trying to change its own Stripe account), the invoice lifecycle, webhooks
signed with Stripe's own test helper (bank payment lifecycle, duplicates, cross-account spoofing,
live-mode rejection, refunds, disputes), receipts with PDF, reminders and the live-key guard.

## Deploying (when ready)

- Host on Vercel or similar; PostgreSQL on Supabase or Neon. The connecting role must own the tables
  and be allowed to `SET ROLE portal_tenant` (the migration grants this).
- Schedule `GET /api/cron/reminders` daily (around 9am Central) with `Authorization: Bearer $CRON_SECRET`.
- Send email from a domain you control, with the DNS records Resend asks for.

## How tenancy works

`tenant(contractorId, fn)` runs a transaction as the `portal_tenant` role with
`app.contractor_id` set, so row-level security limits every query to that contractor's rows. If
the setting is missing, queries return nothing. `system(fn)` bypasses row-level security and is
only used for webhooks, the public page (looked up by its secret code), sign-in, scheduled jobs and scripts.
