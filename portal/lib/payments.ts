import type { Db } from "./db";
import { normalizeInvoice, type InvoiceRow } from "./invoices";

/**
 * Follow-up work that runs only after the database transaction commits, so a
 * retried webhook never sends a second receipt for a rolled-back change.
 */
export type FollowUp =
  | { kind: "receipt"; invoiceId: string; contractorId: string }
  | { kind: "payment_failed"; invoiceId: string; contractorId: string }
  | { kind: "dispute"; invoiceId: string; contractorId: string; amountCents: number };

/**
 * Add a confirmed payment to an invoice. Marks it Paid once the full amount is in.
 * Returns the follow-ups to run after commit.
 */
export async function applySucceededPayment(db: Db, invoiceId: string, amountCents: number): Promise<FollowUp[]> {
  const { rows } = await db.query(
    `update invoices set
       amount_paid_cents = amount_paid_cents + $2,
       status = case when amount_paid_cents + $2 >= total_cents then 'paid'
                     when status = 'payment_started' then 'sent' else status end,
       paid_at = case when amount_paid_cents + $2 >= total_cents then coalesce(paid_at, now()) else paid_at end,
       updated_at = now()
     where id = $1
     returning *`,
    [invoiceId, amountCents],
  );
  const inv: InvoiceRow = normalizeInvoice(rows[0]);
  return inv.status === "paid" ? [{ kind: "receipt", invoiceId, contractorId: inv.contractor_id }] : [];
}

/** Record a manual payment (check, Zelle, cash) the owner marked by hand. */
export async function recordManualPayment(
  db: Db,
  contractorId: string,
  invoiceId: string,
  amountCents: number,
  note: string | null,
  receivedOn: string,
): Promise<FollowUp[]> {
  const { rows } = await db.query(`select status, total_cents, amount_paid_cents from invoices where id = $1 for update`, [invoiceId]);
  const inv = rows[0];
  if (!inv) throw new Error("Invoice not found");
  if (inv.status === "void" || inv.status === "draft") throw new ManualPaymentError("Send the invoice before marking it paid.");
  if (inv.status === "paid") throw new ManualPaymentError("This invoice is already paid.");
  if (amountCents <= 0) throw new ManualPaymentError("Enter the amount you received.");
  await db.query(
    `insert into payments (contractor_id, invoice_id, method, amount_cents, status, manual_note, received_at)
     values ($1, $2, 'manual', $3, 'succeeded', $4, ($5::date + time '12:00'))`,
    [contractorId, invoiceId, amountCents, note?.trim() || null, receivedOn],
  );
  return applySucceededPayment(db, invoiceId, amountCents);
}

export class ManualPaymentError extends Error {}
