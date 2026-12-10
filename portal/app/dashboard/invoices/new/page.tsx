import { InvoiceForm } from "@/components/InvoiceForm";
import { requireSession } from "@/lib/auth";
import { getContractor } from "@/lib/contractors";
import { tenant } from "@/lib/db";
import { addDays, listCustomers, todayIn } from "@/lib/invoices";

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const { contractorId } = await requireSession();
  const { customer } = await searchParams;
  const { contractor, customers } = await tenant(contractorId, async (db) => ({
    contractor: await getContractor(db, contractorId),
    customers: await listCustomers(db),
  }));
  const d = contractor.invoice_defaults;
  return (
    <>
      <h1>New invoice</h1>
      <InvoiceForm
        customers={customers}
        canSend
        initial={{
          customerId: customers.some((c) => c.id === customer) ? customer! : "",
          items: [],
          taxRate: d.tax_rate_bps ? String(d.tax_rate_bps / 100) : "",
          dueDate: addDays(todayIn(contractor.time_zone), d.due_days),
          note: "",
          cardEnabled: d.card_enabled,
        }}
      />
    </>
  );
}
