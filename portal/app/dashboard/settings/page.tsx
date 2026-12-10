import { SettingsForm } from "@/components/SimpleForms";
import { requireSession } from "@/lib/auth";
import { getContractor } from "@/lib/contractors";
import { tenant } from "@/lib/db";

export default async function SettingsPage() {
  const { contractorId } = await requireSession();
  const c = await tenant(contractorId, (db) => getContractor(db, contractorId));
  return (
    <>
      <h1>Invoice settings</h1>
      <SettingsForm defaults={c.invoice_defaults} />
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Payments</h2>
        <p>
          Stripe account: {c.stripe_account_id ? <code>{c.stripe_account_id}</code> : "not connected"} ·{" "}
          {c.charges_enabled ? "taking payments" : "not taking payments yet"}
        </p>
        <p className="small muted">Payouts, bank details, disputes and tax forms are managed in your own Stripe Dashboard.</p>
      </div>
    </>
  );
}
