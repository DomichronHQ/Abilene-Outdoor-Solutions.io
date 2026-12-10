import { findByToken } from "@/lib/checkout";
import { system } from "@/lib/db";
import { renderInvoicePdf } from "@/lib/pdf";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await system((db) => findByToken(db, token));
  if (!found || found.contractor.status !== "active") return new Response("Not found", { status: 404 });
  const pdf = await renderInvoicePdf(found);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="invoice-${found.invoice.number}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
