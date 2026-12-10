import { Client } from "pg";
import Stripe from "stripe";
import { assertTestModeKey } from "../lib/stripe";

/**
 * Stand-in for the onboarding step (build-plan step 2), which waits on whether the
 * owner already has a Stripe account. Links a TEST-MODE connected account to a
 * contractor and copies its charges_enabled flag from Stripe.
 *
 * Usage: npm run contractor:set-stripe-account -- <contractor-slug> <acct_...>
 */
async function main() {
  const [slug, accountId] = process.argv.slice(2);
  if (!slug || !accountId?.startsWith("acct_")) throw new Error("Usage: <contractor-slug> <acct_...>");
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  assertTestModeKey(key);
  const account = await new Stripe(key).accounts.retrieve(accountId);
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      `update contractors set stripe_account_id = $2, charges_enabled = $3 where slug = $1`,
      [slug, accountId, !!account.charges_enabled],
    );
    if (!rowCount) throw new Error(`No contractor with slug ${slug}`);
    console.log(`Linked ${accountId} to ${slug}; charges_enabled=${!!account.charges_enabled}`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
