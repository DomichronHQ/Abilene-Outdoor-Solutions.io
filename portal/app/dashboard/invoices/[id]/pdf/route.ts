import { loadInvoiceForOwner } from "@/app/dashboard/actions";
import { renderInvoicePdf } from "@/lib/pdf";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const full = await loadInvoiceForOwner(id);
  if (!full) return new Response("Not found", { status: 404 });
  const pdf = await renderInvoicePdf(full);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="invoice-${full.invoice.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
