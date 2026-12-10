import { render } from "@react-email/render";
import { getContractor, type Contractor } from "./contractors";
import type { Db } from "./db";
import { system } from "./db";
import { sendEmail } from "./email/send";
import { InvoiceEmail, OwnerNoticeEmail, ReceiptEmail, ReminderEmail, formatDate } from "./email/templates";
import { env } from "./env";
import { amountDueCents, getInvoice, todayIn, UserError } from "./invoices";
import { formatCents } from "./money";
import type { FollowUp } from "./payments";
import { renderInvoicePdf } from "./pdf";

export function publicLink(token: string) {
  return `${env.appUrl}/i/${token}`;
}

async function load(db: Db, contractorId: string, invoiceId: string) {
  const contractor = await getContractor(db, contractorId);
  const full = await getInvoice(db, invoiceId);
  if (!full) throw new Error(`Invoice ${invoiceId} not found`);
  return { contractor, ...full };
}

function replyTo(c: Contractor) {
  return c.invoice_defaults.reply_to || c.owner_email;
}

/** Email the invoice to the customer. Works in a tenant or system transaction. */
export async function sendInvoiceEmail(db: Db, contractorId: string, invoiceId: string) {
  const { contractor, invoice, customer } = await load(db, contractorId, invoiceId);
  if (!customer.email) throw new UserError("Add an email address for this customer first.");
  const props = {
    brand: contractor,
    customerName: customer.name,
    number: invoice.number,
    amountDueCents: amountDueCents(invoice),
    dueDate: invoice.due_date,
    link: publicLink(invoice.public_token),
    note: invoice.note,
  };
  const el = InvoiceEmail(props);
  await sendEmail(db, {
    to: customer.email,
    subject: `Invoice ${invoice.number} from ${contractor.business_name}: ${formatCents(props.amountDueCents)} due ${formatDate(invoice.due_date)}`,
    html: await render(el),
    text: await render(el, { plainText: true }),
    replyTo: replyTo(contractor),
    contractorId,
    invoiceId,
    kind: "invoice",
  });
}

export async function sendReminderEmail(db: Db, contractorId: string, invoiceId: string) {
  const { contractor, invoice, customer } = await load(db, contractorId, invoiceId);
  if (!customer.email) throw new UserError("This customer has no email address.");
  const overdue = invoice.due_date < todayIn(contractor.time_zone);
  const el = ReminderEmail({
    brand: contractor,
    customerName: customer.name,
    number: invoice.number,
    amountDueCents: amountDueCents(invoice),
    dueDate: invoice.due_date,
    link: publicLink(invoice.public_token),
    note: null,
    overdue,
  });
  await sendEmail(db, {
    to: customer.email,
    subject: `${overdue ? "Past due" : "Reminder"}: invoice ${invoice.number} from ${contractor.business_name}`,
    html: await render(el),
    text: await render(el, { plainText: true }),
    replyTo: replyTo(contractor),
    contractorId,
    invoiceId,
    kind: "reminder",
  });
}

async function sendReceipt(db: Db, contractorId: string, invoiceId: string) {
  const { contractor, invoice, items, customer, payments } = await load(db, contractorId, invoiceId);
  const paid = payments.filter((p) => p.status === "succeeded").reduce((s, p) => s + p.amount_cents, 0);
  const pdf = await renderInvoicePdf({ contractor, invoice, items, customer });
  if (customer.email) {
    const el = ReceiptEmail({ brand: contractor, customerName: customer.name, number: invoice.number, paidCents: paid, link: publicLink(invoice.public_token) });
    await sendEmail(db, {
      to: customer.email,
      subject: `Receipt: invoice ${invoice.number} from ${contractor.business_name} is paid`,
      html: await render(el),
      text: await render(el, { plainText: true }),
      replyTo: replyTo(contractor),
      attachments: [{ filename: `invoice-${invoice.number}.pdf`, content: pdf }],
      contractorId,
      invoiceId,
      kind: "receipt",
    });
  }
  await ownerNotice(db, contractor, invoiceId, `Invoice ${invoice.number} is paid`, [
    `${customer.name} paid ${formatCents(paid)} for invoice ${invoice.number}.`,
  ]);
}

async function ownerNotice(db: Db, contractor: Contractor, invoiceId: string, heading: string, lines: string[]) {
  const el = OwnerNoticeEmail({ brand: contractor, heading, lines, link: `${env.appUrl}/dashboard/invoices/${invoiceId}`, linkLabel: "Open invoice" });
  await sendEmail(db, {
    to: contractor.owner_email,
    subject: heading,
    html: await render(el),
    text: await render(el, { plainText: true }),
    contractorId: contractor.id,
    invoiceId,
    kind: "owner_notice",
  });
}

async function runOne(db: Db, f: FollowUp) {
  if (f.kind === "receipt") return sendReceipt(db, f.contractorId, f.invoiceId);
  const { contractor, invoice, customer } = await load(db, f.contractorId, f.invoiceId);
  if (f.kind === "payment_failed") {
    await ownerNotice(db, contractor, f.invoiceId, `Bank payment failed for invoice ${invoice.number}`, [
      `The bank payment from ${customer.name} for invoice ${invoice.number} didn't go through.`,
      `The customer can try again from the same payment link. We've emailed them a reminder.`,
    ]);
    if (customer.email) await sendReminderEmail(db, f.contractorId, f.invoiceId);
  } else if (f.kind === "dispute") {
    await ownerNotice(db, contractor, f.invoiceId, `Payment disputed on invoice ${invoice.number}`, [
      `${customer.name} disputed a payment of ${formatCents(f.amountCents)} on invoice ${invoice.number}.`,
      `Respond to the dispute from your Stripe Dashboard before the deadline Stripe shows there.`,
    ]);
  }
}

/**
 * Run follow-ups after the payment change has committed. Each runs in its own
 * transaction; a failure is logged and doesn't undo the payment.
 */
export async function runFollowUps(followUps: FollowUp[]) {
  for (const f of followUps) {
    try {
      await system((db) => runOne(db, f));
    } catch (err) {
      console.error(`Follow-up ${f.kind} for invoice ${f.invoiceId} failed`, err);
    }
  }
}
