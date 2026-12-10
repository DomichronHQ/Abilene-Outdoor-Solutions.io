import Link from "next/link";
import { StatusBadge } from "@/components/StatusBadge";
import { requireSession } from "@/lib/auth";
import { getContractor } from "@/lib/contractors";
import { tenant } from "@/lib/db";
import { formatDate } from "@/lib/email/templates";
import { amountDueCents, dashboardTotals, displayStatus, listInvoices, todayIn, type InvoiceListFilter } from "@/lib/invoices";
import { formatCents } from "@/lib/money";

const FILTERS: { key: NonNullable<InvoiceListFilter["status"]>; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Unpaid" },
  { key: "overdue", label: "Overdue" },
  { key: "payment_started", label: "Payment started" },
  { key: "paid", label: "Paid" },
  { key: "draft", label: "Drafts" },
  { key: "void", label: "Void" },
];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const { contractorId } = await requireSession();
  const sp = await searchParams;
  const status = (FILTERS.find((f) => f.key === sp.status)?.key ?? "all") as InvoiceListFilter["status"];
  const { invoices, totals, today } = await tenant(contractorId, async (db) => {
    const c = await getContractor(db, contractorId);
    const today = todayIn(c.time_zone);
    return {
      today,
      invoices: await listInvoices(db, today, { status, q: sp.q }),
      totals: await dashboardTotals(db, today, c.time_zone),
    };
  });
  const qs = (s: string) => `/dashboard?status=${s}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`;

  return (
    <>
      <div className="row" style={{ alignItems: "center" }}>
        <h1 style={{ flex: "1 1 auto" }}>Invoices</h1>
        <Link className="btn" href="/dashboard/invoices/new" style={{ flex: "0 0 auto" }}>New invoice</Link>
      </div>
      <div className="stats">
        <div className="stat"><div className="label">Outstanding</div><div className="value">{formatCents(totals.outstandingCents)}</div></div>
        <div className="stat"><div className="label">Paid this month</div><div className="value">{formatCents(totals.paidThisMonthCents)}</div></div>
        <div className="stat"><div className="label">Overdue invoices</div><div className="value">{totals.overdueCount}</div></div>
      </div>
      <div className="filters">
        {FILTERS.map((f) => (
          <Link key={f.key} href={qs(f.key)} className={f.key === status ? "on" : ""}>{f.label}</Link>
        ))}
      </div>
      <form className="row" style={{ marginBottom: 12 }}>
        <input type="hidden" name="status" value={status} />
        <input type="text" name="q" defaultValue={sp.q ?? ""} placeholder="Search by customer or invoice number" aria-label="Search" />
        <button className="btn secondary" style={{ flex: "0 0 auto" }}>Search</button>
      </form>
      {invoices.length === 0 ? (
        <p className="muted">No invoices here yet.</p>
      ) : (
        <table className="responsive card" style={{ padding: 0 }}>
          <thead>
            <tr><th>#</th><th>Customer</th><th>Status</th><th>Due</th><th className="num">Amount</th></tr>
          </thead>
          <tbody>
            {invoices.map((i) => (
              <tr key={i.id} className="clickable">
                <td data-label="Invoice"><Link href={`/dashboard/invoices/${i.id}`}>{i.number}</Link></td>
                <td data-label="Customer">{i.customer_name}</td>
                <td data-label="Status"><StatusBadge status={displayStatus(i, today)} /></td>
                <td data-label="Due">{formatDate(i.due_date)}</td>
                <td data-label="Amount" className="num">
                  {formatCents(i.total_cents)}
                  {i.amount_paid_cents > 0 && amountDueCents(i) > 0 ? <div className="small muted">{formatCents(amountDueCents(i))} due</div> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
