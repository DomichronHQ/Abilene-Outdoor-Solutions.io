import type Stripe from "stripe";
import { canTakeStripePayments, normalizeContractor, type Contractor } from "./contractors";
import { system, type Db } from "./db";
import { env } from "./env";
import { amountDueCents, getInvoice, normalizeInvoice, type InvoiceRow } from "./invoices";
import { getStripe } from "./stripe";

export type PayMethod = "bank" | "card";

/** Look up an invoice by its secret link code. The code is the only key; no login. */
export async function findByToken(db: Db, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { rows } = await db.query(
    `select i.id, i.contractor_id from invoices i where i.public_token = $1 and i.status <> 'draft'`,
    [token],
  );
  if (!rows[0]) return null;
  const { rows: c } = await db.query(`select * from contractors where id = $1`, [rows[0].contractor_id]);
  const contractor = normalizeContractor(c[0]);
  const full = await getInvoice(db, rows[0].id);
  if (!full) return null;
  return { ...full, contractor };
}

export type PayState =
  | { kind: "payable"; amountDueCents: number; methods: PayMethod[] }
  | { kind: "paid" }
  | { kind: "processing" }
  | { kind: "void" }
  | { kind: "closed" } // contractor cancelled: contact the business directly
  | { kind: "unavailable" }; // contractor can't take online payments yet

export function payState(inv: InvoiceRow, contractor: Contractor): PayState {
  if (contractor.status !== "active") return { kind: "closed" };
  if (inv.status === "void") return { kind: "void" };
  if (inv.status === "paid" || amountDueCents(inv) === 0) return { kind: "paid" };
  if (inv.status === "payment_started") return { kind: "processing" };
  if (!canTakeStripePayments(contractor)) return { kind: "unavailable" };
  // Bank payment is always offered and always first; card only if the invoice allows it.
  const methods: PayMethod[] = inv.card_enabled ? ["bank", "card"] : ["bank"];
  return { kind: "payable", amountDueCents: amountDueCents(inv), methods };
}

/** First view by the customer moves Sent to Viewed. */
export async function markViewed(token: string) {
  await system((db) =>
    db.query(
      `update invoices set status = case when status = 'sent' then 'viewed' else status end,
         viewed_at = coalesce(viewed_at, now())
       where public_token = $1 and status <> 'draft'`,
      [token],
    ),
  );
}

export function checkoutParams(
  inv: InvoiceRow,
  contractor: Contractor,
  customerEmail: string | null,
  method: PayMethod,
  amountCents: number,
): Stripe.Checkout.SessionCreateParams {
  const link = `${env.appUrl}/i/${inv.public_token}`;
  const metadata = { invoice_id: inv.id, contractor_id: contractor.id, method };
  const description = `Invoice ${inv.number} from ${contractor.business_name}`;
  const params: Stripe.Checkout.SessionCreateParams = {
    mode: "payment",
    // A filter on the payment methods switched on for the connected account, so ACH Direct
    // Debit must be enabled in the contractor's Stripe payment method settings.
    allowed_payment_method_types: method === "bank" ? ["us_bank_account"] : ["card"],
    line_items: [
      {
        quantity: 1,
        price_data: { currency: "usd", unit_amount: amountCents, product_data: { name: description } },
      },
    ],
    client_reference_id: inv.id,
    metadata,
    payment_intent_data: { description, metadata },
    success_url: `${link}?checkout=success`,
    cancel_url: link,
  };
  if (customerEmail) params.customer_email = customerEmail;
  if (method === "bank") {
    params.payment_method_options = {
      us_bank_account: {
        // Instant verification through the customer's bank login, with micro-deposits as a fallback.
        verification_method: "automatic",
        financial_connections: { permissions: ["payment_method"] },
      },
    };
  }
  return params;
}

export class PayError extends Error {}

/**
 * Create a Checkout session on the contractor's own Stripe account (a direct charge)
 * for the exact amount due, and return its URL.
 */
export async function createCheckoutForToken(token: string, method: PayMethod): Promise<string> {
  const found = await system((db) => findByToken(db, token));
  if (!found) throw new PayError("Invoice not found.");
  const state = payState(found.invoice, found.contractor);
  if (state.kind !== "payable") throw new PayError("This invoice can't be paid online right now.");
  if (!state.methods.includes(method)) throw new PayError("That payment method isn't offered on this invoice.");

  const session = await getStripe().checkout.sessions.create(
    checkoutParams(found.invoice, found.contractor, found.customer.email, method, state.amountDueCents),
    { stripeAccount: found.contractor.stripe_account_id! },
  );
  if (!session.url) throw new Error("Stripe returned a Checkout session without a URL");
  return session.url;
}
