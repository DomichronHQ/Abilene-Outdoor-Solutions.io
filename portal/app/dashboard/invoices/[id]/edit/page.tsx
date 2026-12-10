import { notFound, redirect } from "next/navigation";
import { loadInvoiceForOwner } from "@/app/dashboard/actions";
import { InvoiceForm } from "@/components/InvoiceForm";
import { requireSession } from "@/lib/auth";
import { tenant } from "@/lib/db";
import { canEdit, listCustomers } from "@/lib/invoices";

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { contractorId } = await requireSession();
  const full = await loadInvoiceForOwner(id);
  if (!full) notFound();
  if (!canEdit(full.invoice)) redirect(`/dashboard/invoices/${id}`);
  const customers = await tenant(contractorId, listCustomers);
  const inv = full.invoice;
  return (
    <>
      <h1>Edit invoice {inv.number}</h1>
      {inv.status !== "draft" ? <p className="notice">This invoice was already sent. The customer's link will show your changes; email it again so they know.</p> : null}
      <InvoiceForm
        customers={customers}
        invoiceId={inv.id}
        canSend
        initial={{
          customerId: inv.customer_id,
          items: full.items.map((i) => ({ description: i.description, quantity: String(Number(i.quantity)), price: (i.unit_price_cents / 100).toFixed(2) })),
          taxRate: inv.tax_rate_bps ? String(inv.tax_rate_bps / 100) : "",
          dueDate: inv.due_date,
          note: inv.note ?? "",
          cardEnabled: inv.card_enabled,
        }}
      />
    </>
  );
}
