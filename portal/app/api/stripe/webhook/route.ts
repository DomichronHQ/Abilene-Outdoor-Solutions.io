import type Stripe from "stripe";
import { env } from "@/lib/env";
import { runFollowUps } from "@/lib/notify";
import { getStripe } from "@/lib/stripe";
import { processStripeEvent } from "@/lib/webhooks";

/**
 * Connect webhook endpoint: receives events from contractors' connected accounts.
 * In Stripe (test mode), add an endpoint that listens to "Events on Connected accounts"
 * for: checkout.session.completed, checkout.session.async_payment_succeeded,
 * checkout.session.async_payment_failed, charge.refunded, charge.dispute.created, account.updated.
 */
export async function POST(req: Request) {
  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(body, signature, env.stripeConnectWebhookSecret);
  } catch {
    return new Response("Bad signature", { status: 400 });
  }
  try {
    const outcome = await processStripeEvent(event);
    await runFollowUps(outcome.followUps);
    return Response.json({ received: true, status: outcome.status });
  } catch (err) {
    console.error(`Stripe event ${event.id} (${event.type}) failed`, err);
    // A 500 makes Stripe retry later; the event isn't marked processed.
    return new Response("Processing failed", { status: 500 });
  }
}
