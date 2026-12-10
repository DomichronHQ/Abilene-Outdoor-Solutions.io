"use client";

import { useActionState, useState } from "react";
import { markPaidAction, refundAction, type FormState } from "@/app/dashboard/actions";

export function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btn secondary" onClick={async () => {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }}>
      {copied ? "Copied" : "Copy payment link"}
    </button>
  );
}

export function MarkPaidForm({ invoiceId, amountDue, today }: { invoiceId: string; amountDue: string; today: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(markPaidAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="invoice_id" value={invoiceId} />
      <div className="row">
        <div><label htmlFor="mp_amount">Amount received ($)</label><input id="mp_amount" name="amount" type="text" inputMode="decimal" defaultValue={amountDue} /></div>
        <div><label htmlFor="mp_date">Received on</label><input id="mp_date" name="received_on" type="date" defaultValue={today} /></div>
        <div><label htmlFor="mp_note">How they paid</label><input id="mp_note" name="note" type="text" placeholder="Check #1234, Zelle, cash" /></div>
      </div>
      {state.error ? <p className="error">{state.error}</p> : null}
      {state.ok ? <p className="success">{state.ok}</p> : null}
      <div className="actions"><button className="btn secondary" disabled={pending}>Mark paid</button></div>
    </form>
  );
}

export function RefundForm({ invoiceId, paymentId, max }: { invoiceId: string; paymentId: string; max: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(refundAction, {});
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="link small" onClick={() => setOpen(true)}>Refund…</button>;
  return (
    <form action={action} onSubmit={(e) => { if (!confirm("Refund this amount to the customer?")) e.preventDefault(); }}>
      <input type="hidden" name="invoice_id" value={invoiceId} />
      <input type="hidden" name="payment_id" value={paymentId} />
      <div className="row">
        <div><label htmlFor={`rf_${paymentId}`}>Refund amount ($)</label><input id={`rf_${paymentId}`} name="amount" type="text" inputMode="decimal" defaultValue={max} /></div>
        <button className="btn danger" style={{ flex: "0 0 auto" }} disabled={pending}>Refund</button>
      </div>
      {state.error ? <p className="error">{state.error}</p> : null}
      {state.ok ? <p className="success">{state.ok}</p> : null}
    </form>
  );
}
