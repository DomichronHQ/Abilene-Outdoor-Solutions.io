"use client";

import { useActionState, useMemo, useState } from "react";
import { saveInvoice, type FormState } from "@/app/dashboard/actions";
import { computeTotals, formatCents, parseDollarsToCents, parsePercentToBps, parseQuantityHundredths } from "@/lib/money";

type Row = { description: string; quantity: string; price: string };
type Customer = { id: string; name: string; email: string | null };

export function InvoiceForm(props: {
  customers: Customer[];
  invoiceId?: string;
  initial: { customerId: string; items: Row[]; taxRate: string; dueDate: string; note: string; cardEnabled: boolean };
  canSend: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveInvoice, {});
  const [customerId, setCustomerId] = useState(props.initial.customerId || (props.customers.length ? "" : "new"));
  const [rows, setRows] = useState<Row[]>(props.initial.items.length ? props.initial.items : [{ description: "", quantity: "1", price: "" }]);
  const [taxRate, setTaxRate] = useState(props.initial.taxRate);

  const totals = useMemo(() => {
    const items = rows
      .map((r) => ({ q: parseQuantityHundredths(r.quantity || "1"), p: parseDollarsToCents(r.price) }))
      .filter((r): r is { q: number; p: number } => r.q !== null && r.p !== null)
      .map((r) => ({ quantityHundredths: r.q, unitPriceCents: r.p }));
    return computeTotals(items, parsePercentToBps(taxRate) ?? 0);
  }, [rows, taxRate]);

  const update = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <form action={action}>
      {props.invoiceId ? <input type="hidden" name="invoice_id" value={props.invoiceId} /> : null}
      <input type="hidden" name="items_json" value={JSON.stringify(rows)} />

      <div className="card">
        <label htmlFor="customer_id">Customer</label>
        <select id="customer_id" name="customer_id" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
          <option value="" disabled>Pick a customer</option>
          {props.customers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ""}</option>
          ))}
          <option value="new">+ New customer</option>
        </select>
        {customerId === "new" ? (
          <>
            <div className="row">
              <div><label htmlFor="new_name">Name</label><input id="new_name" name="new_name" type="text" required /></div>
              <div><label htmlFor="new_email">Email</label><input id="new_email" name="new_email" type="email" /></div>
              <div><label htmlFor="new_phone">Mobile number</label><input id="new_phone" name="new_phone" type="tel" /></div>
            </div>
            <label className="inline">
              <input type="checkbox" name="new_sms_consent" /> The customer agreed to get texts from this business
            </label>
            <input type="text" name="new_sms_consent_source" placeholder="How they agreed, e.g. said yes at the estimate on Dec 3" aria-label="How consent was given" />
          </>
        ) : null}
      </div>

      <div className="card items">
        <h2 style={{ marginTop: 0 }}>Line items</h2>
        <div className="item muted small"><span className="desc">Description</span><span>Qty</span><span>Price ($)</span><span className="total">Amount</span><span /></div>
        {rows.map((r, i) => {
          const q = parseQuantityHundredths(r.quantity || "1");
          const p = parseDollarsToCents(r.price);
          return (
            <div className="item" key={i}>
              <input className="desc" type="text" value={r.description} placeholder="Cedar privacy fence, 120 feet" aria-label="Description"
                onChange={(e) => update(i, { description: e.target.value })} />
              <input type="text" inputMode="decimal" value={r.quantity} aria-label="Quantity" onChange={(e) => update(i, { quantity: e.target.value })} />
              <input type="text" inputMode="decimal" value={r.price} placeholder="0.00" aria-label="Price" onChange={(e) => update(i, { price: e.target.value })} />
              <span className="total">{q !== null && p !== null ? formatCents(Math.floor((q * p + 50) / 100)) : "–"}</span>
              <button type="button" className="link" aria-label="Remove line" onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : rows)}>✕</button>
            </div>
          );
        })}
        <button type="button" className="btn secondary" onClick={() => setRows([...rows, { description: "", quantity: "1", price: "" }])}>Add line</button>

        <div className="row" style={{ marginTop: 12 }}>
          <div style={{ maxWidth: 160 }}>
            <label htmlFor="tax_rate">Tax rate (%)</label>
            <input id="tax_rate" name="tax_rate" type="text" inputMode="decimal" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
          </div>
          <div className="totals">
            <div><span>Subtotal</span><span>{formatCents(totals.subtotalCents)}</span></div>
            {totals.taxCents > 0 ? <div><span>Tax</span><span>{formatCents(totals.taxCents)}</span></div> : null}
            <div className="grand"><span>Total</span><span>{formatCents(totals.totalCents)}</span></div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="row">
          <div><label htmlFor="due_date">Due date</label><input id="due_date" name="due_date" type="date" defaultValue={props.initial.dueDate} required /></div>
        </div>
        <label htmlFor="note">Note to the customer</label>
        <textarea id="note" name="note" defaultValue={props.initial.note} placeholder="Thanks for your business! This invoice is the 50% deposit." />
        <label className="inline" style={{ marginTop: 12 }}>
          <input type="checkbox" name="card_enabled" defaultChecked={props.initial.cardEnabled} /> Also let the customer pay by card (bank payment is always offered first)
        </label>
      </div>

      {state.error ? <p className="error">{state.error}</p> : null}
      <div className="actions">
        <button className="btn secondary" name="intent" value="save" disabled={pending}>Save draft</button>
        {props.canSend ? <button className="btn" name="intent" value="send" disabled={pending}>{pending ? "Working…" : "Save and email to customer"}</button> : null}
      </div>
    </form>
  );
}
