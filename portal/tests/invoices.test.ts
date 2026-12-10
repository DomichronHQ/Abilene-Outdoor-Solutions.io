import { beforeAll, describe, expect, it } from "vitest";
import { tenant } from "../lib/db";
import {
  canEdit, createCustomer, createInvoice, dashboardTotals, displayStatus, duplicateInvoice, getInvoice, listInvoices,
  markSent, updateInvoice, voidInvoice, type InvoiceInput,
} from "../lib/invoices";
import { recordManualPayment } from "../lib/payments";
import { makeContractor, resetDb } from "./helpers";

let c: string;
let customer: string;
const base = (over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  customerId: customer,
  items: [
    { description: "Cedar privacy fence, 120 feet", quantityHundredths: 12000, unitPriceCents: 3000 },
    { description: "Gate", quantityHundredths: 100, unitPriceCents: 40000 },
  ],
  taxRateBps: 825,
  dueDate: "2026-12-17",
  note: "Thanks!",
  cardEnabled: true,
  ...over,
});

beforeAll(async () => {
  await resetDb();
  c = await makeContractor("abilene");
  customer = await tenant(c, (db) =>
    createCustomer(db, c, { name: "Pat Smith", email: "PAT@Example.test", phone: "+13255550100", smsConsent: true, smsConsentSource: "Asked on site" }),
  );
});

describe("invoices", () => {
  it("numbers invoices per contractor from 1001 and stores totals in cents", async () => {
    const { first, second } = await tenant(c, async (db) => ({
      first: await getInvoice(db, await createInvoice(db, c, base())),
      second: await getInvoice(db, await createInvoice(db, c, base())),
    }));
    expect(first!.invoice.number).toBe(1001);
    expect(second!.invoice.number).toBe(1002);
    expect(first!.invoice.subtotal_cents).toBe(400000);
    expect(first!.invoice.tax_cents).toBe(33000);
    expect(first!.invoice.total_cents).toBe(433000);
    expect(first!.invoice.status).toBe("draft");
    expect(first!.invoice.public_token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(first!.items.map((i) => i.description)).toEqual(["Cedar privacy fence, 120 feet", "Gate"]);
    expect(first!.customer.email).toBe("pat@example.test");
    expect(first!.customer.sms_consent_at).not.toBeNull();
  });

  it("rejects invalid invoices", async () => {
    await expect(tenant(c, (db) => createInvoice(db, c, base({ items: [] })))).rejects.toThrow(/at least one line item/);
    await expect(tenant(c, (db) => createInvoice(db, c, base({ items: [{ description: "x", quantityHundredths: 100, unitPriceCents: 0 }] })))).rejects.toThrow(/more than zero/);
  });

  it("edits, voids and duplicates under the right rules", async () => {
    await tenant(c, async (db) => {
      const id = await createInvoice(db, c, base());
      await markSent(db, id);
      await updateInvoice(db, c, id, base({ items: [{ description: "Repair", quantityHundredths: 100, unitPriceCents: 10000 }], taxRateBps: 0 }));
      const edited = await getInvoice(db, id);
      expect(edited!.invoice.total_cents).toBe(10000);
      expect(edited!.invoice.status).toBe("sent");
      expect(edited!.items).toHaveLength(1);

      const copyId = await duplicateInvoice(db, c, id, "2026-12-10", 7);
      const copy = await getInvoice(db, copyId);
      expect(copy!.invoice.status).toBe("draft");
      expect(copy!.invoice.due_date).toBe("2026-12-17");
      expect(copy!.invoice.public_token).not.toBe(edited!.invoice.public_token);
      expect(copy!.items[0].description).toBe("Repair");

      await voidInvoice(db, id);
      const voided = await getInvoice(db, id);
      expect(voided!.invoice.status).toBe("void");
      expect(canEdit(voided!.invoice)).toBe(false);
    });
  });

  it("can't void or edit once paid by hand", async () => {
    const id = await tenant(c, async (db) => {
      const id = await createInvoice(db, c, base());
      await markSent(db, id);
      const followUps = await recordManualPayment(db, c, id, 433000, "Check #2201", "2026-12-10");
      expect(followUps).toEqual([{ kind: "receipt", invoiceId: id, contractorId: c }]);
      return id;
    });
    await expect(tenant(c, (db) => voidInvoice(db, id))).rejects.toThrow(/Only unpaid/);
    await expect(tenant(c, (db) => updateInvoice(db, c, id, base()))).rejects.toThrow(/can no longer be edited/);
    await expect(tenant(c, (db) => recordManualPayment(db, c, id, 100, null, "2026-12-10"))).rejects.toThrow(/already paid/);
    const inv = await tenant(c, (db) => getInvoice(db, id));
    expect(inv!.invoice.status).toBe("paid");
    expect(inv!.payments[0]).toMatchObject({ method: "manual", amount_cents: 433000, status: "succeeded", manual_note: "Check #2201" });
  });

  it("derives Overdue and filters, searches and totals", async () => {
    expect(displayStatus({ status: "sent", due_date: "2026-12-01" }, "2026-12-10")).toBe("overdue");
    expect(displayStatus({ status: "payment_started", due_date: "2026-12-01" }, "2026-12-10")).toBe("payment_started");
    expect(displayStatus({ status: "sent", due_date: "2026-12-10" }, "2026-12-10")).toBe("sent");
    await tenant(c, async (db) => {
      const late = await createInvoice(db, c, base({ dueDate: "2026-12-01" }));
      await markSent(db, late);
      const overdue = await listInvoices(db, "2026-12-10", { status: "overdue" });
      expect(overdue.map((i) => i.id)).toEqual([late]);
      expect((await listInvoices(db, "2026-12-10", { q: "pat" })).length).toBeGreaterThan(0);
      expect(await listInvoices(db, "2026-12-10", { q: "nobody" })).toHaveLength(0);
      const totals = await dashboardTotals(db, "2026-12-10", "America/Chicago");
      expect(totals.overdueCount).toBe(1);
      expect(totals.outstandingCents).toBe(433000);
    });
  });
});
