import { Client } from "pg";

/**
 * Create the first contractor, Abilene Outdoor Solutions, with its owner login.
 * Usage: OWNER_EMAIL=owner@example.com npm run db:seed
 * Safe to run twice. Brand colors match the Abilene website (black and gold).
 */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL");
  const ownerEmail = (process.env.OWNER_EMAIL ?? "owner@example.com").toLowerCase();
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(
      `insert into contractors (business_name, slug, website_url, brand_color, accent_color, owner_email, owner_phone, time_zone)
       values ('Abilene Outdoor Solutions', 'abilene-outdoor-solutions', 'https://domichronhq.github.io/Abilene-Outdoor-Solutions.io/',
               '#15140f', '#f4b60a', $1, null, 'America/Chicago')
       on conflict (slug) do update set owner_email = excluded.owner_email
       returning id`,
      [ownerEmail],
    );
    await client.query(
      `insert into users (contractor_id, email, role) values ($1, $2, 'owner') on conflict (email) do nothing`,
      [rows[0].id, ownerEmail],
    );
    console.log(`Contractor ${rows[0].id} ready; owner sign-in email ${ownerEmail}`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
