import type { Db } from "./db";
import type { InvoiceDefaults } from "./invoices";

export type Contractor = {
  id: string;
  business_name: string;
  slug: string;
  website_url: string | null;
  logo_url: string | null;
  brand_color: string;
  accent_color: string;
  owner_email: string;
  owner_phone: string | null;
  time_zone: string;
  stripe_account_id: string | null;
  charges_enabled: boolean;
  invoice_defaults: InvoiceDefaults;
  status: "active" | "cancelled";
};

const DEFAULTS: InvoiceDefaults = { due_days: 7, card_enabled: true, other_ways_to_pay: "", reply_to: null, tax_rate_bps: 0 };

export function normalizeContractor(row: Record<string, unknown>): Contractor {
  const c = row as Contractor;
  return { ...c, invoice_defaults: { ...DEFAULTS, ...(c.invoice_defaults ?? {}) } };
}

export async function getContractor(db: Db, id: string): Promise<Contractor> {
  const { rows } = await db.query(`select * from contractors where id = $1`, [id]);
  if (!rows[0]) throw new Error("Contractor not found");
  return normalizeContractor(rows[0]);
}

export async function updateInvoiceDefaults(db: Db, id: string, defaults: InvoiceDefaults) {
  await db.query(`update contractors set invoice_defaults = $2 where id = $1`, [id, JSON.stringify(defaults)]);
}

/** Can this contractor take card/bank payments through Stripe right now? */
export function canTakeStripePayments(c: Pick<Contractor, "status" | "stripe_account_id" | "charges_enabled">): boolean {
  return c.status === "active" && !!c.stripe_account_id && c.charges_enabled;
}
