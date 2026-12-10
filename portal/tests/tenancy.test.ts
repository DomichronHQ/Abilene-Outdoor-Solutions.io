import { beforeAll, describe, expect, it } from "vitest";
import { system, tenant } from "../lib/db";
import { createCustomer, createInvoice, getInvoice, listInvoices } from "../lib/invoices";
import { makeContractor, resetDb } from "./helpers";

let a: string;
let b: string;
let invoiceB: string;

beforeAll(async () => {
  await resetDb();
  a = await makeContractor("alpha");
  b = await makeContractor("bravo");
  invoiceB = await tenant(b, async (db) => {
    const cust = await createCustomer(db, b, { name: "Bea", email: "bea@x.test", phone: null, smsConsent: false, smsConsentSource: null });
    return createInvoice(db, b, {
      customerId: cust, items: [{ description: "Gate", quantityHundredths: 100, unitPriceCents: 50000 }],
      taxRateBps: 0, dueDate: "2026-12-20", note: null, cardEnabled: true,
    });
  });
});

describe("row-level security", () => {
  it("hides another contractor's invoices, customers and items", async () => {
    await tenant(a, async (db) => {
      expect(await getInvoice(db, invoiceB)).toBeNull();
      expect(await listInvoices(db, "2026-12-10")).toHaveLength(0);
      expect((await db.query("select * from customers")).rows).toHaveLength(0);
      expect((await db.query("select * from invoice_items")).rows).toHaveLength(0);
      expect((await db.query("select * from contractors")).rows.map((r) => r.id)).toEqual([a]);
    });
  });

  it("blocks writing rows for another contractor", async () => {
    await expect(
      tenant(a, (db) => db.query(`insert into customers (contractor_id, name) values ($1, 'Sneaky')`, [b])),
    ).rejects.toThrow(/row-level security/);
    const res = await tenant(a, (db) => db.query(`update invoices set note = 'x' where id = $1`, [invoiceB]));
    expect(res.rowCount).toBe(0);
  });

  it("stops a tenant from changing its own Stripe account or reading sign-in tokens", async () => {
    await expect(tenant(a, (db) => db.query(`update contractors set stripe_account_id = 'acct_evil'`))).rejects.toThrow(/permission denied/);
    await expect(tenant(a, (db) => db.query(`select * from login_tokens`))).rejects.toThrow(/permission denied/);
    await expect(tenant(a, (db) => db.query(`select * from webhook_events`))).rejects.toThrow(/permission denied/);
  });

  it("fails closed when no contractor is set", async () => {
    const rows = await system(async (db) => {
      await db.query("set local role portal_tenant");
      return (await db.query("select * from invoices")).rows;
    });
    expect(rows).toHaveLength(0);
  });
});
