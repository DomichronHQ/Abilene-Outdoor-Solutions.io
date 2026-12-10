import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Contractor } from "./contractors";
import { formatDate } from "./email/templates";
import type { CustomerRow, InvoiceItemRow, InvoiceRow } from "./invoices";
import { amountDueCents } from "./invoices";
import { formatCents, formatQuantity, lineTotalCents } from "./money";

const s = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica", color: "#22201a" },
  header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 24 },
  business: { fontSize: 18, fontFamily: "Helvetica-Bold" },
  title: { fontSize: 22, fontFamily: "Helvetica-Bold", textAlign: "right" },
  muted: { color: "#5f5c52" },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#dcdad0", paddingVertical: 6 },
  th: { fontFamily: "Helvetica-Bold" },
  desc: { flex: 1 },
  qty: { width: 50, textAlign: "right" },
  price: { width: 80, textAlign: "right" },
  amount: { width: 90, textAlign: "right" },
  totals: { marginTop: 12, alignSelf: "flex-end", width: 220 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  bold: { fontFamily: "Helvetica-Bold" },
  stamp: { marginTop: 24, fontSize: 16, fontFamily: "Helvetica-Bold", color: "#2f5d3a" },
});

export type PdfData = {
  contractor: Contractor;
  invoice: InvoiceRow;
  items: InvoiceItemRow[];
  customer: CustomerRow;
};

function InvoicePdf({ contractor, invoice, items, customer }: PdfData) {
  const due = amountDueCents(invoice);
  return (
    <Document title={`Invoice ${invoice.number}`} author={contractor.business_name}>
      <Page size="LETTER" style={s.page}>
        <View style={s.header}>
          <View>
            <Text style={[s.business, { color: contractor.brand_color }]}>{contractor.business_name}</Text>
            {contractor.website_url ? <Text style={s.muted}>{contractor.website_url}</Text> : null}
            <Text style={s.muted}>{contractor.owner_email}</Text>
            {contractor.owner_phone ? <Text style={s.muted}>{contractor.owner_phone}</Text> : null}
          </View>
          <View>
            <Text style={s.title}>INVOICE {invoice.number}</Text>
            <Text style={{ textAlign: "right" }}>Due {formatDate(invoice.due_date)}</Text>
          </View>
        </View>
        <View style={{ marginBottom: 18 }}>
          <Text style={s.muted}>Bill to</Text>
          <Text style={s.bold}>{customer.name}</Text>
          {customer.email ? <Text>{customer.email}</Text> : null}
        </View>
        <View style={[s.row, s.th]}>
          <Text style={s.desc}>Description</Text>
          <Text style={s.qty}>Qty</Text>
          <Text style={s.price}>Price</Text>
          <Text style={s.amount}>Amount</Text>
        </View>
        {items.map((i) => (
          <View style={s.row} key={i.id} wrap={false}>
            <Text style={s.desc}>{i.description}</Text>
            <Text style={s.qty}>{formatQuantity(i.quantity)}</Text>
            <Text style={s.price}>{formatCents(i.unit_price_cents)}</Text>
            <Text style={s.amount}>{formatCents(lineTotalCents(Math.round(Number(i.quantity) * 100), i.unit_price_cents))}</Text>
          </View>
        ))}
        <View style={s.totals}>
          <View style={s.totalRow}><Text>Subtotal</Text><Text>{formatCents(invoice.subtotal_cents)}</Text></View>
          {invoice.tax_cents > 0 ? (
            <View style={s.totalRow}><Text>Tax ({invoice.tax_rate_bps / 100}%)</Text><Text>{formatCents(invoice.tax_cents)}</Text></View>
          ) : null}
          <View style={s.totalRow}><Text style={s.bold}>Total</Text><Text style={s.bold}>{formatCents(invoice.total_cents)}</Text></View>
          {invoice.amount_paid_cents > 0 ? (
            <View style={s.totalRow}><Text>Paid</Text><Text>-{formatCents(invoice.amount_paid_cents)}</Text></View>
          ) : null}
          <View style={s.totalRow}><Text style={s.bold}>Amount due</Text><Text style={s.bold}>{formatCents(due)}</Text></View>
        </View>
        {invoice.status === "paid" ? <Text style={s.stamp}>PAID{invoice.paid_at ? ` ${new Date(invoice.paid_at).toLocaleDateString("en-US")}` : ""}</Text> : null}
        {invoice.status === "void" ? <Text style={[s.stamp, { color: "#9b2c2c" }]}>VOID</Text> : null}
        {invoice.note ? <Text style={{ marginTop: 24 }}>{invoice.note}</Text> : null}
      </Page>
    </Document>
  );
}

export function renderInvoicePdf(data: PdfData): Promise<Buffer> {
  return renderToBuffer(<InvoicePdf {...data} />);
}
