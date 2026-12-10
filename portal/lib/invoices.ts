import type { Db } from "./db";
import { computeTotals } from "./money";
import { randomToken } from "./tokens";

export type InvoiceStatus = "draft" | "sent" | "viewed" | "payment_started" | "paid" | "payment_failed" | "void";
export type DisplayStatus = InvoiceStatus | "overdue";

export const STATUS_LABELS: Record<DisplayStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  viewed: "Viewed",
  payment_started: "Payment started",
  paid: "Paid",
  payment_failed: "Payment failed",
  overdue: "Overdue",
  void: "Void",
};

export type InvoiceDefaults = {
  due_days: number;
  card_enabled: boolean;
  other_ways_to_pay: string;
  reply_to: string | null;
  tax_rate_bps: number;
};

export type ItemInput = { description: string; quantityHundredths: number; unitPriceCents: number };

export type InvoiceInput = {
  customerId: string;
  items: ItemInput[];
  taxRateBps: number;
  dueDate: string; // YYYY-MM-DD
  note: string | null;
  cardEnabled: boolean;
};

export type CustomerInput = {
  name: string;
  email: string | null;
  phone: string | null;
  smsConsent: boolean;
  smsConsentSource: string | null;
};

export type InvoiceRow = {
  id: string;
  contractor_id: string;
  customer_id: string;
  number: number;
  status: InvoiceStatus;
  subtotal_cents: number;
  tax_rate_bps: number;
  tax_cents: number;
  total_cents: number;
  amount_paid_cents: number;
  card_enabled: boolean;
  due_date: string;
  public_token: string;
  note: string | null;
  sent_at: Date | null;
  viewed_at: Date | null;
  paid_at: Date | null;
  voided_at: Date | null;
  created_at: Date;
};

export type InvoiceItemRow = {
  id: string;
  position: number;
  description: string;
  quantity: string;
  unit_price_cents: number;
};

export type PaymentRow = {
  id: string;
  method: "bank" | "card" | "manual";
  amount_cents: number;
  status: "processing" | "succeeded" | "failed";
  manual_note: string | null;
  stripe_payment_intent_id: string | null;
  received_at: Date | null;
  refunded_cents: number;
  disputed_at: Date | null;
  created_at: Date;
};

export type CustomerRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  sms_consent_at: Date | null;
  sms_consent_source: string | null;
  sms_opted_out_at: Date | null;
};

// Statuses in which the money owed is still open.
export const OPEN_STATUSES: InvoiceStatus[] = ["sent", "viewed", "payment_started", "payment_failed"];
const EDITABLE: InvoiceStatus[] = ["draft", "sent", "viewed", "payment_failed"];

export function amountDueCents(inv: Pick<InvoiceRow, "total_cents" | "amount_paid_cents">): number {
  return Math.max(0, Number(inv.total_cents) - Number(inv.amount_paid_cents));
}

/** "Overdue" is derived: an unpaid, sent invoice whose due date is before today. */
export function displayStatus(inv: Pick<InvoiceRow, "status" | "due_date">, today: string): DisplayStatus {
  if ((inv.status === "sent" || inv.status === "viewed" || inv.status === "payment_failed") && inv.due_date < today) {
    return "overdue";
  }
  return inv.status;
}

export function canEdit(inv: Pick<InvoiceRow, "status" | "amount_paid_cents">): boolean {
  return EDITABLE.includes(inv.status) && Number(inv.amount_paid_cents) === 0;
}

export function canVoid(inv: Pick<InvoiceRow, "status" | "amount_paid_cents">): boolean {
  return inv.status !== "void" && inv.status !== "paid" && inv.status !== "payment_started" && Number(inv.amount_paid_cents) === 0;
}

/** Today's date (YYYY-MM-DD) in a time zone. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function validateInvoiceInput(input: InvoiceInput): string | null {
  if (!input.customerId) return "Pick a customer.";
  if (input.items.length === 0) return "Add at least one line item.";
  if (input.items.length > 100) return "An invoice can have at most 100 line items.";
  for (const item of input.items) {
    if (!item.description.trim()) return "Every line item needs a description.";
    if (item.quantityHundredths <= 0) return "Quantities must be more than zero.";
    if (item.unitPriceCents < 0) return "Prices can't be negative.";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return "Pick a due date.";
  const { totalCents } = computeTotals(input.items, input.taxRateBps);
  if (totalCents <= 0) return "The invoice total must be more than zero.";
  // Stripe's per-payment maximum for USD is $999,999.99.
  if (totalCents > 99_999_999) return "The invoice total is too large.";
  return null;
}

// ---------- customers ----------

export async function listCustomers(db: Db): Promise<CustomerRow[]> {
  const { rows } = await db.query(
    `select id, name, email, phone, sms_consent_at, sms_consent_source, sms_opted_out_at
     from customers order by lower(name)`,
  );
  return rows;
}

export async function createCustomer(db: Db, contractorId: string, input: CustomerInput): Promise<string> {
  const { rows } = await db.query(
    `insert into customers (contractor_id, name, email, phone, sms_consent_at, sms_consent_source)
     values ($1, $2, $3, $4, case when $5 then now() end, case when $5 then $6 end)
     returning id`,
    [contractorId, input.name.trim(), input.email?.trim().toLowerCase() || null, input.phone?.trim() || null, input.smsConsent, input.smsConsentSource],
  );
  return rows[0].id;
}

export async function updateCustomerConsent(db: Db, customerId: string, consent: boolean, source: string | null) {
  await db.query(
    `update customers set
       sms_consent_at = case when $2 then coalesce(sms_consent_at, now()) end,
       sms_consent_source = case when $2 then coalesce($3, sms_consent_source) end
     where id = $1`,
    [customerId, consent, source],
  );
}

// ---------- invoices ----------

async function writeItems(db: Db, contractorId: string, invoiceId: string, items: ItemInput[]) {
  await db.query(`delete from invoice_items where invoice_id = $1`, [invoiceId]);
  for (const [i, item] of items.entries()) {
    await db.query(
      `insert into invoice_items (contractor_id, invoice_id, position, description, quantity, unit_price_cents)
       values ($1, $2, $3, $4, $5, $6)`,
      [contractorId, invoiceId, i, item.description.trim(), (item.quantityHundredths / 100).toFixed(2), item.unitPriceCents],
    );
  }
}

export async function createInvoice(db: Db, contractorId: string, input: InvoiceInput): Promise<string> {
  const error = validateInvoiceInput(input);
  if (error) throw new UserError(error);
  const totals = computeTotals(input.items, input.taxRateBps);
  const { rows: num } = await db.query(
    `update contractors set next_invoice_number = next_invoice_number + 1 where id = $1
     returning next_invoice_number - 1 as number`,
    [contractorId],
  );
  if (!num[0]) throw new Error("Contractor not found");
  const { rows } = await db.query(
    `insert into invoices (contractor_id, customer_id, number, subtotal_cents, tax_rate_bps, tax_cents, total_cents,
                           card_enabled, due_date, public_token, note)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
    [
      contractorId, input.customerId, num[0].number, totals.subtotalCents, input.taxRateBps, totals.taxCents,
      totals.totalCents, input.cardEnabled, input.dueDate, randomToken(), input.note?.trim() || null,
    ],
  );
  await writeItems(db, contractorId, rows[0].id, input.items);
  return rows[0].id;
}

export async function updateInvoice(db: Db, contractorId: string, invoiceId: string, input: InvoiceInput): Promise<void> {
  const error = validateInvoiceInput(input);
  if (error) throw new UserError(error);
  const inv = await lockInvoice(db, invoiceId);
  if (!canEdit(inv)) throw new UserError("This invoice can no longer be edited.");
  const totals = computeTotals(input.items, input.taxRateBps);
  await db.query(
    `update invoices set customer_id = $2, subtotal_cents = $3, tax_rate_bps = $4, tax_cents = $5, total_cents = $6,
       card_enabled = $7, due_date = $8, note = $9, updated_at = now()
     where id = $1`,
    [invoiceId, input.customerId, totals.subtotalCents, input.taxRateBps, totals.taxCents, totals.totalCents,
     input.cardEnabled, input.dueDate, input.note?.trim() || null],
  );
  await writeItems(db, contractorId, invoiceId, input.items);
}

export async function voidInvoice(db: Db, invoiceId: string): Promise<void> {
  const inv = await lockInvoice(db, invoiceId);
  if (!canVoid(inv)) throw new UserError("Only unpaid invoices with no payment in progress can be voided.");
  await db.query(`update invoices set status = 'void', voided_at = now(), updated_at = now() where id = $1`, [invoiceId]);
}

export async function duplicateInvoice(db: Db, contractorId: string, invoiceId: string, today: string, dueDays: number): Promise<string> {
  const full = await getInvoice(db, invoiceId);
  if (!full) throw new UserError("Invoice not found.");
  return createInvoice(db, contractorId, {
    customerId: full.invoice.customer_id,
    items: full.items.map((i) => ({
      description: i.description,
      quantityHundredths: Math.round(Number(i.quantity) * 100),
      unitPriceCents: Number(i.unit_price_cents),
    })),
    taxRateBps: full.invoice.tax_rate_bps,
    dueDate: addDays(today, dueDays),
    note: full.invoice.note,
    cardEnabled: full.invoice.card_enabled,
  });
}

/** Mark a draft as sent (resending a sent invoice keeps its status). */
export async function markSent(db: Db, invoiceId: string): Promise<void> {
  await db.query(
    `update invoices set status = case when status = 'draft' then 'sent' else status end,
       sent_at = coalesce(sent_at, now()), updated_at = now()
     where id = $1`,
    [invoiceId],
  );
}

async function lockInvoice(db: Db, invoiceId: string): Promise<InvoiceRow> {
  const { rows } = await db.query(`select * from invoices where id = $1 for update`, [invoiceId]);
  if (!rows[0]) throw new UserError("Invoice not found.");
  return normalizeInvoice(rows[0]);
}

export function normalizeInvoice(row: Record<string, unknown>): InvoiceRow {
  const r = row as InvoiceRow & { due_date: string | Date };
  return {
    ...r,
    subtotal_cents: Number(r.subtotal_cents),
    tax_cents: Number(r.tax_cents),
    total_cents: Number(r.total_cents),
    amount_paid_cents: Number(r.amount_paid_cents),
    due_date: typeof r.due_date === "string" ? r.due_date : isoDate(r.due_date),
  };
}

function isoDate(d: Date): string {
  // pg returns DATE as a local-midnight Date; format it back without shifting the day.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function getInvoice(db: Db, invoiceId: string) {
  const { rows } = await db.query(`select * from invoices where id = $1`, [invoiceId]);
  if (!rows[0]) return null;
  const invoice = normalizeInvoice(rows[0]);
  // One connection runs one query at a time, so these are sequential.
  const items = await db.query(`select id, position, description, quantity, unit_price_cents from invoice_items where invoice_id = $1 order by position`, [invoiceId]);
  const customer = await db.query(`select id, name, email, phone, sms_consent_at, sms_consent_source, sms_opted_out_at from customers where id = $1`, [invoice.customer_id]);
  const payments = await db.query(`select * from payments where invoice_id = $1 order by created_at`, [invoiceId]);
  return {
    invoice,
    items: items.rows.map((i) => ({ ...i, unit_price_cents: Number(i.unit_price_cents) })) as InvoiceItemRow[],
    customer: customer.rows[0] as CustomerRow,
    payments: payments.rows.map((p) => ({ ...p, amount_cents: Number(p.amount_cents), refunded_cents: Number(p.refunded_cents) })) as PaymentRow[],
  };
}

export type InvoiceListFilter = { status?: DisplayStatus | "open" | "all"; q?: string };

export async function listInvoices(db: Db, today: string, filter: InvoiceListFilter = {}) {
  const where: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => `$${params.push(v)}`;
  const s = filter.status ?? "all";
  if (s === "overdue") where.push(`i.status in ('sent','viewed','payment_failed') and i.due_date < ${p(today)}`);
  else if (s === "open") where.push(`i.status in ('sent','viewed','payment_started','payment_failed')`);
  // Sent, Viewed and Payment failed exclude the overdue ones, matching the badge the owner sees.
  else if (s === "sent" || s === "viewed" || s === "payment_failed") where.push(`i.status = ${p(s)} and i.due_date >= ${p(today)}`);
  else if (s !== "all") where.push(`i.status = ${p(s)}`);
  if (filter.q?.trim()) {
    const escaped = filter.q.trim().toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const n = p(`%${escaped}%`);
    where.push(`(lower(c.name) like ${n} or lower(coalesce(c.email, '')) like ${n} or i.number::text like ${n})`);
  }
  const { rows } = await db.query(
    `select i.*, c.name as customer_name
     from invoices i join customers c on c.id = i.customer_id
     ${where.length ? `where ${where.join(" and ")}` : ""}
     order by i.number desc limit 200`,
    params,
  );
  return rows.map((r) => ({ ...normalizeInvoice(r), customer_name: r.customer_name as string }));
}

export async function dashboardTotals(db: Db, today: string, timeZone: string) {
  const { rows } = await db.query(
    `select
       coalesce(sum(total_cents - amount_paid_cents) filter (where status in ('sent','viewed','payment_started','payment_failed')), 0) as outstanding,
       count(*) filter (where status in ('sent','viewed','payment_failed') and due_date < $1) as overdue
     from invoices`,
    [today],
  );
  const { rows: paid } = await db.query(
    `select coalesce(sum(amount_cents - refunded_cents), 0) as paid_this_month
     from payments
     where status = 'succeeded'
       and date_trunc('month', received_at at time zone $1) = date_trunc('month', now() at time zone $1)`,
    [timeZone],
  );
  return {
    outstandingCents: Number(rows[0].outstanding),
    overdueCount: Number(rows[0].overdue),
    paidThisMonthCents: Number(paid[0].paid_this_month),
  };
}

/** An error whose message is safe to show the owner. */
export class UserError extends Error {}
