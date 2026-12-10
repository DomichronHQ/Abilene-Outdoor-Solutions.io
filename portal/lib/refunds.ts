import type { Db } from "./db";
import { getStripe } from "./stripe";

export class RefundError extends Error {}

/** Refund all or part of a Stripe payment on the contractor's own account. */
export async function refundPayment(db: Db, contractorId: string, paymentId: string, amountCents: number) {
  const { rows } = await db.query(
    `select p.*, c.stripe_account_id from payments p join contractors c on c.id = p.contractor_id
     where p.id = $1 and p.contractor_id = $2 for update of p`,
    [paymentId, contractorId],
  );
  const p = rows[0];
  if (!p) throw new RefundError("Payment not found.");
  if (p.method === "manual") throw new RefundError("Payments marked by hand are refunded outside the app.");
  if (p.status !== "succeeded") throw new RefundError("Only completed payments can be refunded.");
  const refundable = Number(p.amount_cents) - Number(p.refunded_cents);
  if (amountCents <= 0 || amountCents > refundable) throw new RefundError("Enter an amount up to what's left to refund.");
  await getStripe().refunds.create(
    { payment_intent: p.stripe_payment_intent_id, amount: amountCents },
    { stripeAccount: p.stripe_account_id, idempotencyKey: `refund:${paymentId}:${Number(p.refunded_cents)}:${amountCents}` },
  );
  // The charge.refunded webhook sets the exact figure from Stripe; this shows it right away.
  await db.query(`update payments set refunded_cents = refunded_cents + $2 where id = $1`, [paymentId, amountCents]);
}
