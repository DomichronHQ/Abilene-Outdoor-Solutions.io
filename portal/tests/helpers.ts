import { Client, Pool } from "pg";
import { setPool, system } from "../lib/db";
import { setEmailTransport, type OutgoingEmail } from "../lib/email/send";
import { migrate } from "../scripts/migrate";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/portal_test";

process.env.DATABASE_URL = TEST_DB;
process.env.APP_URL = "https://pay.example.test";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-123";
process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_test_secret";

export const sentEmails: OutgoingEmail[] = [];

export async function resetDb() {
  const c = new Client({ connectionString: TEST_DB });
  await c.connect();
  await c.query("drop schema public cascade; create schema public;");
  await c.end();
  await migrate(TEST_DB, () => {});
  setPool(new Pool({ connectionString: TEST_DB }));
  sentEmails.length = 0;
  setEmailTransport(async (e) => {
    sentEmails.push(e);
    return { id: `test_${sentEmails.length}`, status: "sent" };
  });
}

export async function makeContractor(slug: string, opts: { stripeAccount?: string; chargesEnabled?: boolean } = {}) {
  return system(async (db) => {
    const { rows } = await db.query(
      `insert into contractors (business_name, slug, owner_email, stripe_account_id, charges_enabled)
       values ($1, $2, $3, $4, $5) returning id`,
      [`Biz ${slug}`, slug, `${slug}@owner.test`, opts.stripeAccount ?? null, opts.chargesEnabled ?? false],
    );
    await db.query(`insert into users (contractor_id, email) values ($1, $2)`, [rows[0].id, `${slug}@owner.test`]);
    return rows[0].id as string;
  });
}
