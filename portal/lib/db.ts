import { Pool, types, type PoolClient } from "pg";
import { env } from "./env";

// DATE columns come back as "YYYY-MM-DD" strings (no time-zone shifting), and BIGINT
// (cents, counts) as numbers. Cents stay far below Number.MAX_SAFE_INTEGER.
types.setTypeParser(1082, (v) => v);
types.setTypeParser(20, (v) => Number(v));

let pool: Pool | undefined;

export function getPool(): Pool {
  if (!pool) pool = new Pool({ connectionString: env.databaseUrl, max: 10 });
  return pool;
}

/** Replace the pool (tests). */
export function setPool(p: Pool | undefined) {
  pool = p;
}

export type Db = PoolClient;

async function inTransaction<T>(fn: (db: Db) => Promise<T>, setup?: (db: Db) => Promise<void>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    if (setup) await setup(client);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Run queries as one contractor. Row-level security limits every read and write to
 * rows whose contractor_id matches, so a bug in a WHERE clause cannot leak data.
 */
export function tenant<T>(contractorId: string, fn: (db: Db) => Promise<T>): Promise<T> {
  return inTransaction(fn, async (db) => {
    await db.query("set local role portal_tenant");
    await db.query("select set_config('app.contractor_id', $1, true)", [contractorId]);
  });
}

/**
 * Run queries as the platform, bypassing row-level security. Only for work that is
 * not done on behalf of a signed-in owner: Stripe webhooks, the public invoice page
 * (looked up by its secret token), sign-in, scheduled jobs and admin scripts.
 */
export function system<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  return inTransaction(fn);
}
