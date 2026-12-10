"use client";

import { useActionState } from "react";
import { addCustomerAction, saveSettingsAction, type FormState } from "@/app/dashboard/actions";
import type { InvoiceDefaults } from "@/lib/invoices";

export function AddCustomerForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(addCustomerAction, {});
  return (
    <form action={action} className="card">
      <h2 style={{ marginTop: 0 }}>Add a customer</h2>
      <div className="row">
        <div><label htmlFor="c_name">Name</label><input id="c_name" name="name" type="text" required /></div>
        <div><label htmlFor="c_email">Email</label><input id="c_email" name="email" type="email" /></div>
        <div><label htmlFor="c_phone">Mobile number</label><input id="c_phone" name="phone" type="tel" /></div>
      </div>
      <label className="inline"><input type="checkbox" name="sms_consent" /> The customer agreed to get texts from this business</label>
      <input type="text" name="sms_consent_source" placeholder="How they agreed, e.g. said yes at the estimate on Dec 3" aria-label="How consent was given" />
      {state.error ? <p className="error">{state.error}</p> : null}
      {state.ok ? <p className="success">{state.ok}</p> : null}
      <div className="actions"><button className="btn" disabled={pending}>Add customer</button></div>
    </form>
  );
}

export function SettingsForm({ defaults }: { defaults: InvoiceDefaults }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveSettingsAction, {});
  return (
    <form action={action} className="card">
      <div className="row">
        <div><label htmlFor="due_days">Payment terms (days until due)</label><input id="due_days" name="due_days" type="number" min={0} max={120} defaultValue={defaults.due_days} /></div>
        <div><label htmlFor="tax_rate">Default tax rate (%)</label><input id="tax_rate" name="tax_rate" type="text" inputMode="decimal" defaultValue={defaults.tax_rate_bps ? defaults.tax_rate_bps / 100 : ""} /></div>
        <div><label htmlFor="reply_to">Reply-to email for invoices</label><input id="reply_to" name="reply_to" type="email" defaultValue={defaults.reply_to ?? ""} placeholder="Your email is used if blank" /></div>
      </div>
      <label className="inline" style={{ marginTop: 12 }}>
        <input type="checkbox" name="card_enabled" defaultChecked={defaults.card_enabled} /> Offer card payment on new invoices (costs you 2.9% + 30¢; bank payment is 0.8%, capped at $5)
      </label>
      <label htmlFor="other_ways">"Other ways to pay" note</label>
      <textarea id="other_ways" name="other_ways_to_pay" defaultValue={defaults.other_ways_to_pay} placeholder="Zelle: payments@yourbusiness.com. Checks payable to Your Business, mailed to …" />
      <p className="small muted">Shown under the pay buttons on every invoice. Mark those payments as paid by hand when they arrive.</p>
      {state.error ? <p className="error">{state.error}</p> : null}
      {state.ok ? <p className="success">{state.ok}</p> : null}
      <div className="actions"><button className="btn" disabled={pending}>Save settings</button></div>
    </form>
  );
}
