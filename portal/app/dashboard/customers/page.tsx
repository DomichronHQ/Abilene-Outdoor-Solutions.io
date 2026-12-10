import Link from "next/link";
import { setConsentAction } from "../actions";
import { AddCustomerForm } from "@/components/SimpleForms";
import { requireSession } from "@/lib/auth";
import { tenant } from "@/lib/db";
import { listCustomers } from "@/lib/invoices";

export default async function CustomersPage() {
  const { contractorId } = await requireSession();
  const customers = await tenant(contractorId, listCustomers);
  return (
    <>
      <h1>Customers</h1>
      <AddCustomerForm />
      {customers.length === 0 ? <p className="muted">No customers yet.</p> : (
        <table className="card responsive">
          <thead><tr><th>Name</th><th>Email</th><th>Mobile</th><th>Texts</th><th /></tr></thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id}>
                <td data-label="Name">{c.name}</td>
                <td data-label="Email">{c.email ?? <span className="muted">None</span>}</td>
                <td data-label="Mobile">{c.phone ?? <span className="muted">None</span>}</td>
                <td data-label="Texts">
                  {c.sms_opted_out_at ? (
                    <span className="badge overdue">Opted out</span>
                  ) : c.sms_consent_at ? (
                    <>
                      <span className="badge paid">Agreed {new Date(c.sms_consent_at).toLocaleDateString("en-US")}</span>
                      {c.sms_consent_source ? <div className="small muted">{c.sms_consent_source}</div> : null}
                      <form action={setConsentAction}>
                        <input type="hidden" name="customer_id" value={c.id} /><input type="hidden" name="consent" value="no" />
                        <button className="link small">Remove consent</button>
                      </form>
                    </>
                  ) : (
                    <form action={setConsentAction}>
                      <input type="hidden" name="customer_id" value={c.id} /><input type="hidden" name="consent" value="yes" />
                      <button className="link small">Record consent</button>
                    </form>
                  )}
                </td>
                <td><Link href={`/dashboard/invoices/new?customer=${c.id}`}>New invoice</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="small muted">Texting isn't switched on yet. Consent you record now will be used once your business is registered for texts.</p>
    </>
  );
}
