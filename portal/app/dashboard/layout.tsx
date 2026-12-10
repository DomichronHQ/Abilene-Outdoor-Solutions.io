import Link from "next/link";
import { signOut } from "../auth/verify/actions";
import { requireSession } from "@/lib/auth";
import { getContractor } from "@/lib/contractors";
import { tenant } from "@/lib/db";

// Test mode until the live-test step; the owner signs in to their own Stripe Dashboard.
const STRIPE_DASHBOARD_URL = "https://dashboard.stripe.com/test/payments";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { contractorId } = await requireSession();
  const contractor = await tenant(contractorId, (db) => getContractor(db, contractorId));
  return (
    <>
      <header className="topbar" style={{ ["--brand" as string]: contractor.brand_color, ["--accent" as string]: contractor.accent_color }}>
        <div className="inner">
          <span className="name">{contractor.business_name}</span>
          <Link href="/dashboard">Invoices</Link>
          <Link href="/dashboard/customers">Customers</Link>
          <Link href="/dashboard/settings">Settings</Link>
          <a href={STRIPE_DASHBOARD_URL} target="_blank" rel="noreferrer">Stripe ↗</a>
          <form action={signOut}><button className="link">Sign out</button></form>
        </div>
      </header>
      <main>
        {!contractor.charges_enabled ? (
          <p className="notice">
            Online payments aren't switched on yet. You can create and email invoices, but the pay buttons stay hidden until your
            Stripe account is connected and approved.
          </p>
        ) : null}
        {children}
      </main>
    </>
  );
}
