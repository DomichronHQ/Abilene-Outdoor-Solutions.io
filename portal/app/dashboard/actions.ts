"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { getContractor, updateInvoiceDefaults } from "@/lib/contractors";
import { tenant } from "@/lib/db";
import {
  createCustomer, createInvoice, duplicateInvoice, getInvoice, markSent, todayIn, updateCustomerConsent, updateInvoice,
  UserError, voidInvoice, type InvoiceInput,
} from "@/lib/invoices";
import { parseDollarsToCents, parsePercentToBps, parseQuantityHundredths } from "@/lib/money";
import { runFollowUps, sendInvoiceEmail, sendReminderEmail } from "@/lib/notify";
import { ManualPaymentError, recordManualPayment, type FollowUp } from "@/lib/payments";
import { RefundError, refundPayment } from "@/lib/refunds";

export type FormState = { error?: string; ok?: string };

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

function friendly(err: unknown): FormState {
  if (err instanceof UserError || err instanceof ManualPaymentError || err instanceof RefundError) return { error: err.message };
  console.error(err);
  return { error: "Something went wrong. Please try again." };
}

function parseInvoiceForm(f: FormData, customerId: string): InvoiceInput | string {
  let raw: { description: string; quantity: string; price: string }[];
  try {
    raw = JSON.parse(str(f, "items_json") || "[]");
  } catch {
    return "Couldn't read the line items.";
  }
  const items = [];
  for (const r of raw) {
    if (!r.description?.trim() && !r.price?.trim()) continue; // skip blank rows
    const q = parseQuantityHundredths(r.quantity || "1");
    const p = parseDollarsToCents(r.price || "");
    if (q === null) return `Check the quantity for "${r.description}".`;
    if (p === null) return `Check the price for "${r.description}".`;
    items.push({ description: r.description ?? "", quantityHundredths: q, unitPriceCents: p });
  }
  const tax = parsePercentToBps(str(f, "tax_rate"));
  if (tax === null) return "Enter the tax rate as a percentage, such as 8.25.";
  return {
    customerId,
    items,
    taxRateBps: tax,
    dueDate: str(f, "due_date"),
    note: str(f, "note") || null,
    cardEnabled: f.get("card_enabled") === "on",
  };
}

/** Create or update an invoice; optionally send it right away. */
export async function saveInvoice(_prev: FormState, f: FormData): Promise<FormState> {
  const { contractorId } = await requireSession();
  const invoiceId = str(f, "invoice_id");
  const send = str(f, "intent") === "send";
  let savedId: string;
  try {
    savedId = await tenant(contractorId, async (db) => {
      let customerId = str(f, "customer_id");
      if (customerId === "new") {
        const name = str(f, "new_name");
        if (!name) throw new UserError("Enter the new customer's name.");
        const email = str(f, "new_email");
        if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new UserError("Check the customer's email address.");
        const consent = f.get("new_sms_consent") === "on";
        customerId = await createCustomer(db, contractorId, {
          name, email: email || null, phone: str(f, "new_phone") || null,
          smsConsent: consent, smsConsentSource: consent ? str(f, "new_sms_consent_source") || "Recorded by owner on invoice form" : null,
        });
      }
      const input = parseInvoiceForm(f, customerId);
      if (typeof input === "string") throw new UserError(input);
      const id = invoiceId ? (await updateInvoice(db, contractorId, invoiceId, input), invoiceId) : await createInvoice(db, contractorId, input);
      if (send) {
        await sendInvoiceEmail(db, contractorId, id);
        await markSent(db, id);
      }
      return id;
    });
  } catch (err) {
    return friendly(err);
  }
  revalidatePath("/dashboard");
  redirect(`/dashboard/invoices/${savedId}${send ? "?sent=1" : ""}`);
}

async function invoiceAction(f: FormData, fn: (db: Parameters<Parameters<typeof tenant>[1]>[0], contractorId: string, id: string) => Promise<string | void>) {
  const { contractorId } = await requireSession();
  const id = str(f, "invoice_id");
  let next: string | void;
  try {
    next = await tenant(contractorId, (db) => fn(db, contractorId, id));
  } catch (err) {
    const { error } = friendly(err);
    redirect(`/dashboard/invoices/${id}?error=${encodeURIComponent(error ?? "")}`);
  }
  revalidatePath("/dashboard");
  redirect(next ?? `/dashboard/invoices/${id}`);
}

export async function sendInvoiceAction(f: FormData) {
  await invoiceAction(f, async (db, c, id) => {
    await sendInvoiceEmail(db, c, id);
    await markSent(db, id);
    return `/dashboard/invoices/${id}?sent=1`;
  });
}

export async function sendReminderAction(f: FormData) {
  await invoiceAction(f, async (db, c, id) => {
    await sendReminderEmail(db, c, id);
    return `/dashboard/invoices/${id}?reminded=1`;
  });
}

export async function voidInvoiceAction(f: FormData) {
  await invoiceAction(f, (db, _c, id) => voidInvoice(db, id));
}

export async function duplicateInvoiceAction(f: FormData) {
  await invoiceAction(f, async (db, c, id) => {
    const contractor = await getContractor(db, c);
    const copy = await duplicateInvoice(db, c, id, todayIn(contractor.time_zone), contractor.invoice_defaults.due_days);
    return `/dashboard/invoices/${copy}/edit`;
  });
}

export async function markPaidAction(_prev: FormState, f: FormData): Promise<FormState> {
  const { contractorId } = await requireSession();
  const amount = parseDollarsToCents(str(f, "amount"));
  if (amount === null || amount <= 0) return { error: "Enter the amount you received." };
  const receivedOn = str(f, "received_on");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(receivedOn)) return { error: "Pick the date you received it." };
  let followUps: FollowUp[];
  try {
    followUps = await tenant(contractorId, (db) =>
      recordManualPayment(db, contractorId, str(f, "invoice_id"), amount, str(f, "note") || null, receivedOn),
    );
  } catch (err) {
    return friendly(err);
  }
  await runFollowUps(followUps);
  revalidatePath("/dashboard");
  // The form disappears once the invoice is paid, so confirm on the page itself.
  redirect(`/dashboard/invoices/${str(f, "invoice_id")}?recorded=1`);
}

export async function refundAction(_prev: FormState, f: FormData): Promise<FormState> {
  const { contractorId } = await requireSession();
  const amount = parseDollarsToCents(str(f, "amount"));
  if (amount === null) return { error: "Enter the amount to refund." };
  try {
    await tenant(contractorId, (db) => refundPayment(db, contractorId, str(f, "payment_id"), amount));
  } catch (err) {
    return friendly(err);
  }
  revalidatePath(`/dashboard/invoices/${str(f, "invoice_id")}`);
  return { ok: "Refund requested. Stripe returns the money to the customer's original payment method." };
}

export async function addCustomerAction(_prev: FormState, f: FormData): Promise<FormState> {
  const { contractorId } = await requireSession();
  const name = str(f, "name");
  if (!name) return { error: "Enter a name." };
  const email = str(f, "email");
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Check the email address." };
  const consent = f.get("sms_consent") === "on";
  await tenant(contractorId, (db) =>
    createCustomer(db, contractorId, {
      name, email: email || null, phone: str(f, "phone") || null,
      smsConsent: consent, smsConsentSource: consent ? str(f, "sms_consent_source") || "Recorded by owner" : null,
    }),
  );
  revalidatePath("/dashboard/customers");
  return { ok: `Added ${name}.` };
}

export async function setConsentAction(f: FormData) {
  const { contractorId } = await requireSession();
  const consent = str(f, "consent") === "yes";
  await tenant(contractorId, (db) => updateCustomerConsent(db, str(f, "customer_id"), consent, consent ? "Recorded by owner" : null));
  revalidatePath("/dashboard/customers");
}

export async function saveSettingsAction(_prev: FormState, f: FormData): Promise<FormState> {
  const { contractorId } = await requireSession();
  const dueDays = Number(str(f, "due_days"));
  if (!Number.isInteger(dueDays) || dueDays < 0 || dueDays > 120) return { error: "Payment terms must be 0 to 120 days." };
  const tax = parsePercentToBps(str(f, "tax_rate"));
  if (tax === null) return { error: "Enter the tax rate as a percentage, such as 8.25." };
  const replyTo = str(f, "reply_to");
  if (replyTo && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(replyTo)) return { error: "Check the reply-to email address." };
  const otherWays = str(f, "other_ways_to_pay");
  if (otherWays.length > 1000) return { error: "Keep the \"Other ways to pay\" note under 1,000 characters." };
  await tenant(contractorId, (db) =>
    updateInvoiceDefaults(db, contractorId, {
      due_days: dueDays,
      card_enabled: f.get("card_enabled") === "on",
      other_ways_to_pay: otherWays,
      reply_to: replyTo || null,
      tax_rate_bps: tax,
    }),
  );
  revalidatePath("/dashboard/settings");
  return { ok: "Settings saved." };
}

/** For pages: load an invoice for the signed-in contractor or 404. */
export async function loadInvoiceForOwner(id: string) {
  const { contractorId } = await requireSession();
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return tenant(contractorId, async (db) => {
    const full = await getInvoice(db, id);
    return full ? { ...full, contractor: await getContractor(db, contractorId) } : null;
  });
}
