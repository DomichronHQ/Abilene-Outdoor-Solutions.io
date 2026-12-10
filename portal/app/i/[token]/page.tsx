import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { payAction } from "./actions";
import { findByToken, markViewed, payState } from "@/lib/checkout";
import { system } from "@/lib/db";
import { formatDate } from "@/lib/email/templates";
import { amountDueCents } from "@/lib/invoices";
import { formatCents, formatQuantity, lineTotalCents } from "@/lib/money";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoice", robots: { index: false, follow: false } };

export default async function PublicInvoicePage({ params, searchParams }: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ checkout?: string }>;
}) {
  const { token } = await params;
  const { checkout } = await searchParams;
  const found = await system((db) => findByToken(db, token));
  if (!found) notFound();
  const { invoice: inv, items, contractor: c } = found;
  if (c.status === "active") await markViewed(token);
  const state = payState(inv, c);
  const otherWays = c.invoice_defaults.other_ways_to_pay;

  return (
    <div className="pay" style={{ ["--brand" as string]: c.brand_color, ["--accent" as string]: c.accent_color }}>
      <div className="head">{c.logo_url ? <img src={c.logo_url} alt={c.business_name} /> : c.business_name}</div>
      <div className="body">
        {state.kind === "closed" ? (
          <p className="notice">Online payment for this invoice is no longer available. Please contact {c.business_name} directly{c.owner_phone ? ` at ${c.owner_phone}` : ""}.</p>
        ) : (
          <>
            <div className="muted">Invoice {inv.number} · due {formatDate(inv.due_date)}</div>
            {state.kind === "paid" ? (
              <>
                <div className="due">Paid</div>
                <p className="success">Thank you! This invoice is paid in full{inv.paid_at ? ` as of ${new Date(inv.paid_at).toLocaleDateString("en-US")}` : ""}.</p>
              </>
            ) : state.kind === "void" ? (
              <p className="notice">This invoice was cancelled by {c.business_name}. Nothing is owed on it.</p>
            ) : (
              <div className="due">{formatCents(amountDueCents(inv))}</div>
            )}

            {checkout === "success" && state.kind !== "paid" ? (
              <p className="success">Thanks! Your payment was submitted. Bank payments take up to 4 business days to clear, and you'll get a receipt by email once it does.</p>
            ) : null}
            {checkout === "error" ? <p className="error">We couldn't start the payment. Please try again, or contact {c.business_name}.</p> : null}
            {state.kind === "processing" && checkout !== "success" ? (
              <p className="notice">A payment for this invoice is in progress. Bank payments take up to 4 business days to clear.</p>
            ) : null}

            {state.kind === "payable" ? (
              <div style={{ display: "grid", gap: 10, margin: "16px 0" }}>
                <form action={payAction}>
                  <input type="hidden" name="token" value={token} /><input type="hidden" name="method" value="bank" />
                  <button className="btn big">Pay by bank (recommended)</button>
                </form>
                {state.methods.includes("card") ? (
                  <form action={payAction}>
                    <input type="hidden" name="token" value={token} /><input type="hidden" name="method" value="card" />
                    <button className="btn big secondary">Pay by card</button>
                  </form>
                ) : null}
                <p className="small muted" style={{ margin: 0 }}>Payments are handled securely by Stripe. Paying by bank lets you sign in to your bank to confirm your account.</p>
              </div>
            ) : null}
            {state.kind === "unavailable" ? <p className="notice">Online payment isn't available for this invoice yet. Please contact {c.business_name} to pay.</p> : null}
            {otherWays && (state.kind === "payable" || state.kind === "unavailable") ? (
              <div className="card" style={{ background: "#faf9f4" }}>
                <strong>Other ways to pay</strong>
                <p style={{ whiteSpace: "pre-line", margin: "6px 0 0" }}>{otherWays}</p>
              </div>
            ) : null}

            <table style={{ marginTop: 16 }}>
              <thead><tr><th>Description</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td>{i.description}{Number(i.quantity) !== 1 ? <div className="small muted">{formatQuantity(i.quantity)} × {formatCents(i.unit_price_cents)}</div> : null}</td>
                    <td className="num">{formatCents(lineTotalCents(Math.round(Number(i.quantity) * 100), i.unit_price_cents))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="totals" style={{ marginTop: 8 }}>
              {inv.tax_cents > 0 ? <div><span>Subtotal</span><span>{formatCents(inv.subtotal_cents)}</span></div> : null}
              {inv.tax_cents > 0 ? <div><span>Tax</span><span>{formatCents(inv.tax_cents)}</span></div> : null}
              <div className="grand"><span>Total</span><span>{formatCents(inv.total_cents)}</span></div>
              {inv.amount_paid_cents > 0 ? <div><span>Paid</span><span>−{formatCents(inv.amount_paid_cents)}</span></div> : null}
            </div>
            {inv.note ? <p style={{ whiteSpace: "pre-line" }}>{inv.note}</p> : null}
            <p><a href={`/i/${token}/pdf`}>Download PDF</a></p>
            <p className="small muted">Questions? Contact {c.business_name} at <a href={`mailto:${c.invoice_defaults.reply_to || c.owner_email}`}>{c.invoice_defaults.reply_to || c.owner_email}</a>{c.owner_phone ? ` or ${c.owner_phone}` : ""}.</p>
          </>
        )}
      </div>
    </div>
  );
}
