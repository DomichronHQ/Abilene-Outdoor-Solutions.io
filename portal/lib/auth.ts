import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { system } from "./db";
import { env } from "./env";
import { hmac, randomToken, safeEqual, sha256 } from "./tokens";

const COOKIE = "portal_session";
const SESSION_DAYS = 30;
const LINK_MINUTES = 15;

export type Session = { userId: string; contractorId: string; email: string };

/** Create a one-time sign-in token for an email. Returns null if no such user. */
export async function createLoginToken(email: string): Promise<{ token: string; userId: string; contractorId: string } | null> {
  const normalized = email.trim().toLowerCase();
  return system(async (db) => {
    const { rows } = await db.query(
      `select u.id, u.contractor_id from users u join contractors c on c.id = u.contractor_id
       where u.email = $1 and c.status = 'active'`,
      [normalized],
    );
    if (!rows[0]) return null;
    const token = randomToken(32);
    await db.query(
      `insert into login_tokens (user_id, token_hash, expires_at) values ($1, $2, now() + make_interval(mins => $3))`,
      [rows[0].id, sha256(token), LINK_MINUTES],
    );
    return { token, userId: rows[0].id, contractorId: rows[0].contractor_id };
  });
}

/** Consume a sign-in token. Returns the session it grants, or null if invalid, used or expired. */
export async function consumeLoginToken(token: string): Promise<Session | null> {
  return system(async (db) => {
    const { rows } = await db.query(
      `update login_tokens t set used_at = now()
       from users u
       where t.token_hash = $1 and t.used_at is null and t.expires_at > now() and u.id = t.user_id
       returning u.id as user_id, u.contractor_id, u.email`,
      [sha256(token)],
    );
    if (!rows[0]) return null;
    return { userId: rows[0].user_id, contractorId: rows[0].contractor_id, email: rows[0].email };
  });
}

export function encodeSession(s: Session, secret: string, now = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({ u: s.userId, c: s.contractorId, e: s.email, x: now + SESSION_DAYS * 86400_000 }),
  ).toString("base64url");
  return `${payload}.${hmac(secret, payload)}`;
}

export function decodeSession(value: string | undefined, secret: string, now = Date.now()): Session | null {
  if (!value) return null;
  const [payload, sig] = value.split(".");
  if (!payload || !sig || !safeEqual(sig, hmac(secret, payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof data.x !== "number" || data.x < now) return null;
    return { userId: data.u, contractorId: data.c, email: data.e };
  } catch {
    return null;
  }
}

export async function setSessionCookie(s: Session) {
  (await cookies()).set(COOKIE, encodeSession(s, env.sessionSecret), {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(COOKIE);
}

export async function getSession(): Promise<Session | null> {
  const session = decodeSession((await cookies()).get(COOKIE)?.value, env.sessionSecret);
  if (!session) return null;
  // A cancelled contractor's sessions stop working immediately.
  const active = await system(async (db) => {
    const { rows } = await db.query(
      `select 1 from users u join contractors c on c.id = u.contractor_id where u.id = $1 and c.status = 'active'`,
      [session.userId],
    );
    return rows.length > 0;
  });
  return active ? session : null;
}

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}
