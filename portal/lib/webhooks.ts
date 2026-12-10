import type Stripe from "stripe";
import { system, type Db } from "./db";
import { applySucceededPayment, type FollowUp } from "./payments";

type Outcome = { status: "processed" | "duplicate" | "ignored"; followUps: FollowUp[] };

const HANDLED = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "charge.refunded",
  "charge.dispute.created",
  "account.updated",
]);

/**
 * Process one verified Stripe event exactly once. The event id is recorded in the same
 * transaction as its effects: a concurrent duplicate waits on the row lock and then sees
 * it as processed; a failure rolls both back so Stripe's retry processes it again.
 */
export async function processStripeEvent(event: Stripe.Event): Promise<Outcome> {
  if (event.livemode) {
    // Test mode only until the live-test step of the build plan.
    throw new Error("Live-mode Stripe event rejected: this deployment is test mode only.");
  }
  return system(async (db) => {
    const { rows } = await db.query(
      `insert into webhook_events (provider, event_id, event_type) values ('stripe', $1, $2)
       on conflict (provider, event_id) do update set event_type = excluded.event_type
       returning processed_at`,
      [event.id, event.type],
    );
    if (rows[0].processed_at) return { status: "duplicate", followUps: [] };

    const followUps = HANDLED.has(event.type) ? await handle(db, event) : null;
    await db.query(`update webhook_events set processed_at = now() where provider = 'stripe' and event_id = $1`, [event.id]);
    return followUps === null ? { status: "ignored", followUps: [] } : { status: "processed", followUps };
  });
}

/** The contractor whose connected account sent this event. */
async function contractorForAccount(db: Db, accountId: string | undefined): Promise<string | null> {
  if (!accountId) return null;
  const { rows } = await db.query(`select id from contractors where stripe_account_id = $1`, [accountId]);
  return rows[0]?.id ?? null;
}

/** The invoice a Checkout session pays, only if it belongs to the sending account's contractor. */
async function invoiceForSession(db: Db, contractorId: string, session: Stripe.Checkout.Session) {
  const invoiceId = session.metadata?.invoice_id ?? session.client_reference_id;
  if (!invoiceId || !/^[0-9a-f-]{36}$/.test(invoiceId)) return null;
  const { rows } = await db.query(
    `select id, contractor_id, status from invoices where id = $1 and contractor_id = $2 for update`,
    [invoiceId, contractorId],
  );
  return rows[0] ?? null;
}

function idOf(v: string | { id: string } | null | undefined): string | null {
  return v == null ? null : typeof v === "string" ? v : v.id;
}

async function handle(db: Db, event: Stripe.Event): Promise<FollowUp[]> {
  const contractorId = await contractorForAccount(db, event.account);
  if (!contractorId) return []; // Not one of our connected accounts (or the platform's own events).

  switch (event.type) {
    case "account.updated": {
      const account = event.data.object as Stripe.Account;
      await db.query(`update contractors set charges_enabled = $2 where id = $1`, [contractorId, !!account.charges_enabled]);
      return [];
    }

    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode !== "payment") return [];
      const inv = await invoiceForSession(db, contractorId, session);
      if (!inv) return [];
      const method = session.metadata?.method === "card" ? "card" : "bank";
      const amount = session.amount_total ?? 0;
      const paid = session.payment_status === "paid";
      const inserted = await db.query(
        `insert into payments (contractor_id, invoice_id, method, amount_cents, status, stripe_checkout_session_id,
                               stripe_payment_intent_id, received_at)
         values ($1, $2, $3, $4, $5, $6, $7, case when $5 = 'succeeded' then now() end)
         on conflict (stripe_checkout_session_id) do nothing
         returning id`,
        [contractorId, inv.id, method, amount, paid ? "succeeded" : "processing", session.id, idOf(session.payment_intent)],
      );
      if (!inserted.rows[0]) return [];
      if (paid) return applySucceededPayment(db, inv.id, amount);
      // Bank payments take a few business days to clear.
      await db.query(
        `update invoices set status = 'payment_started', updated_at = now() where id = $1 and status <> 'paid'`,
        [inv.id],
      );
      return [];
    }

    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      const inv = await invoiceForSession(db, contractorId, session);
      if (!inv) return [];
      const { rows } = await db.query(
        `update payments set status = 'succeeded', received_at = now(),
           stripe_payment_intent_id = coalesce(stripe_payment_intent_id, $3)
         where stripe_checkout_session_id = $1 and contractor_id = $2 and status <> 'succeeded'
         returning amount_cents`,
        [session.id, contractorId, idOf(session.payment_intent)],
      );
      if (rows[0]) return applySucceededPayment(db, inv.id, Number(rows[0].amount_cents));
      // The completed event never arrived (or was dropped): record the payment now.
      const ins = await db.query(
        `insert into payments (contractor_id, invoice_id, method, amount_cents, status, stripe_checkout_session_id,
                               stripe_payment_intent_id, received_at)
         values ($1, $2, 'bank', $3, 'succeeded', $4, $5, now())
         on conflict (stripe_checkout_session_id) do nothing returning id`,
        [contractorId, inv.id, session.amount_total ?? 0, session.id, idOf(session.payment_intent)],
      );
      return ins.rows[0] ? applySucceededPayment(db, inv.id, session.amount_total ?? 0) : [];
    }

    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const inv = await invoiceForSession(db, contractorId, session);
      if (!inv) return [];
      await db.query(
        `insert into payments (contractor_id, invoice_id, method, amount_cents, status, stripe_checkout_session_id, stripe_payment_intent_id)
         values ($1, $2, 'bank', $3, 'failed', $4, $5)
         on conflict (stripe_checkout_session_id) do update set status = 'failed'`,
        [contractorId, inv.id, session.amount_total ?? 0, session.id, idOf(session.payment_intent)],
      );
      await db.query(
        `update invoices set status = 'payment_failed', updated_at = now() where id = $1 and status = 'payment_started'`,
        [inv.id],
      );
      return [{ kind: "payment_failed", invoiceId: inv.id, contractorId }];
    }

    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      await db.query(
        `update payments set refunded_cents = $3 where stripe_payment_intent_id = $1 and contractor_id = $2`,
        [idOf(charge.payment_intent), contractorId, charge.amount_refunded],
      );
      return [];
    }

    case "charge.dispute.created": {
      const dispute = event.data.object as Stripe.Dispute;
      const { rows } = await db.query(
        `update payments set disputed_at = now() where stripe_payment_intent_id = $1 and contractor_id = $2
         returning invoice_id`,
        [idOf(dispute.payment_intent), contractorId],
      );
      return rows[0] ? [{ kind: "dispute", invoiceId: rows[0].invoice_id, contractorId, amountCents: dispute.amount }] : [];
    }
  }
  return [];
}
