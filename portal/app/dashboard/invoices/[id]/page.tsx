import Link from "next/link";
import { notFound } from "next/navigation";
import {
  duplicateInvoiceAction, loadInvoiceForOwner, sendInvoiceAction, sendReminderAction, voidInvoiceAction,
} from "@/app/dashboard/actions";
import { CopyLinkButton, MarkPaidForm, RefundForm } from "@/components/OwnerForms";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDate } from "@/lib/email/templates";
import { amountDueCents, canEdit, canVoid, displayStatus, todayIn } from "@/lib/invoices";
import { formatCents, formatQuantity, lineTotalCents } from "@/lib/money";
import { publicLink } from "@/lib/notify";

const METHOD = { bank: "Bank payment", card: "Card", manual: "Marked paid by hand" } as const;
const PAY_STATUS = { processing: "Clearing", succeeded: "Received", failed: "Failed" } as const;

export default async function InvoicePage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sent?: string; reminded?: string; recorded?: string; error?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const full = await loadInvoiceForOwner(id);
  if (!full) notFound();
  const { invoice: inv, items, customer, payments, contractor } = full;
  const today = todayIn(contractor.time_zone);
  const due = amountDueCents(inv);
  const open = ["sent", "viewed", "payment_failed"].includes(inv.status);
  const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;

  return (
    <>
      <p><Link href="/dashboard">← All invoices</Link></p>
      <div className="row" style={{ alignItems: "center" }}>
        <h1 style={{ flex: "1 1 auto" }}>Invoice {inv.number} <StatusBadge status={displayStatus(inv, today)} /></h1>
      </div>
      {sp.sent ? <p className="success">Invoice emailed to {customer.email}.</p> : null}
      {sp.reminded ? <p className="success">Reminder emailed to {customer.email}.</p> : null}
      {sp.recorded ? <p className="success">Payment recorded{inv.status === "paid" ? " and a receipt emailed to the customer" : ""}.</p> : null}
      {sp.error ? <p className="error">{sp.error}</p> : null}

      <div className="actions">
        {inv.status === "draft" ? (
          <form action={sendInvoiceAction}>{hidden("invoice_id", inv.id)}<button className="btn" disabled={!customer.email}>Email to customer</button></form>
        ) : null}
        {open ? (
          <form action={sendReminderAction}>{hidden("invoice_id", inv.id)}<button className="btn secondary" disabled={!customer.email}>Send reminder</button></form>
        ) : null}
        {inv.status !== "draft" && inv.status !== "void" ? <CopyLinkButton url={publicLink(inv.public_token)} /> : null}
        {canEdit(inv) ? <Link className="btn secondary" href={`/dashboard/invoices/${inv.id}/edit`}>Edit</Link> : null}
        <a className="btn secondary" href={`/dashboard/invoices/${inv.id}/pdf`} target="_blank">PDF</a>
        <form action={duplicateInvoiceAction}>{hidden("invoice_id", inv.id)}<button className="btn secondary">Duplicate</button></form>
        {canVoid(inv) ? (
          <form action={voidInvoiceAction}>{hidden("invoice_id", inv.id)}<button className="btn danger">Void</button></form>
        ) : null}
      </div>
      {!customer.email ? <p className="notice">This customer has no email address, so the invoice can't be emailed. Copy the payment link instead.</p> : null}

      <div className="card">
        <div className="row">
          <div>
            <div className="muted small">Bill to</div>
            <strong>{customer.name}</strong>
            <div>{customer.email ?? "No email"}</div>
            {customer.phone ? <div>{customer.phone}</div> : null}
          </div>
          <div>
            <div className="muted small">Due</div>
            <strong>{formatDate(inv.due_date)}</strong>
            {inv.sent_at ? <div className="small muted">Sent {new Date(inv.sent_at).toLocaleDateString("en-US")}</div> : null}
            {inv.viewed_at ? <div className="small muted">Viewed {new Date(inv.viewed_at).toLocaleDateString("en-US")}</div> : null}
          </div>
          <div>
            <div className="muted small">Amount due</div>
            <strong style={{ fontSize: "1.4rem" }}>{formatCents(due)}</strong>
          </div>
        </div>
        <table style={{ marginTop: 16 }}>
          <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td>{i.description}</td>
                <td className="num">{formatQuantity(i.quantity)}</td>
                <td className="num">{formatCents(i.unit_price_cents)}</td>
                <td className="num">{formatCents(lineTotalCents(Math.round(Number(i.quantity) * 100), i.unit_price_cents))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="totals" style={{ marginTop: 8 }}>
          <div><span>Subtotal</span><span>{formatCents(inv.subtotal_cents)}</span></div>
          {inv.tax_cents > 0 ? <div><span>Tax ({inv.tax_rate_bps / 100}%)</span><span>{formatCents(inv.tax_cents)}</span></div> : null}
          <div className="grand"><span>Total</span><span>{formatCents(inv.total_cents)}</span></div>
          {inv.amount_paid_cents > 0 ? <div><span>Paid</span><span>−{formatCents(inv.amount_paid_cents)}</span></div> : null}
        </div>
        {inv.note ? <p style={{ whiteSpace: "pre-line" }}>{inv.note}</p> : null}
        <p className="small muted">Card payments {inv.card_enabled ? "allowed" : "turned off"} on this invoice. Bank payment is always offered.</p>
      </div>

      <h2>Payments</h2>
      {payments.length === 0 ? <p className="muted">No payments yet.</p> : (
        <table className="card responsive">
          <thead><tr><th>Date</th><th>Method</th><th>Status</th><th className="num">Amount</th><th /></tr></thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <td data-label="Date">{new Date(p.received_at ?? p.created_at).toLocaleDateString("en-US")}</td>
                <td data-label="Method">{METHOD[p.method]}{p.manual_note ? <div className="small muted">{p.manual_note}</div> : null}</td>
                <td data-label="Status">
                  {PAY_STATUS[p.status]}
                  {p.refunded_cents > 0 ? <div className="small">Refunded {formatCents(p.refunded_cents)}</div> : null}
                  {p.disputed_at ? <div className="small" style={{ color: "var(--red)" }}>Disputed: respond in Stripe</div> : null}
                </td>
                <td data-label="Amount" className="num">{formatCents(p.amount_cents)}</td>
                <td>
                  {p.method !== "manual" && p.status === "succeeded" && p.refunded_cents < p.amount_cents ? (
                    <RefundForm invoiceId={inv.id} paymentId={p.id} max={((p.amount_cents - p.refunded_cents) / 100).toFixed(2)} />
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {open && due > 0 ? (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Paid by check, Zelle or cash?</h2>
          <MarkPaidForm invoiceId={inv.id} amountDue={(due / 100).toFixed(2)} today={today} />
        </div>
      ) : null}
    </>
  );
}
