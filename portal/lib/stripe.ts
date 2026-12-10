import Stripe from "stripe";
import { env } from "./env";

let client: Stripe | undefined;

/**
 * Refuse live keys. The build plan keeps everything in Stripe test mode until the
 * "first live test" step; that step removes this guard on purpose.
 */
export function assertTestModeKey(key: string) {
  if (!/^(sk|rk)_test_/.test(key)) {
    throw new Error(
      "Only Stripe test-mode keys (sk_test_ or rk_test_) are allowed until the live-test step of the build plan.",
    );
  }
}

export function getStripe(): Stripe {
  if (!client) {
    const key = env.stripeSecretKey;
    assertTestModeKey(key);
    client = new Stripe(key, { appInfo: { name: "contractor-invoice-portal" } });
  }
  return client;
}

/** Replace the client (tests). */
export function setStripe(s: Stripe | undefined) {
  client = s;
}
