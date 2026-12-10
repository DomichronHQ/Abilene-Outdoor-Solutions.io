import Stripe from "stripe";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { checkoutParams, findByToken, payState } from "../lib/checkout";
import { system, tenant } from "../lib/db";
import { createCustomer, createInvoice, getInvoice, markSent } from "../lib/invoices";
import { runFollowUps } from "../lib/notify";
import { sendDueReminders } from "../lib/reminders";
import { assertTestModeKey } from "../lib/stripe";
import { processStripeEvent } from "../lib/webhooks";
import { makeContractor, resetDb, sentEmails } from "./helpers";

const ACCT = "acct_test_abilene";
const OTHER_ACCT = "acct_test_other";
const stripe = new Stripe("sk_test_dummy");
let c: string;
let n = 0;

beforeAll(async () => {
  await resetDb();
  c = await makeContractor("abilene", { stripeAccount: ACCT, chargesEnabled: true });
  await makeContractor("other", { stripeAccount: OTHER_ACCT, chargesEnabled: true });
});
beforeEach(() => {
  sentEmails.length = 0;
});

async function sentInvoice(opts: { cardEnabled?: boolean; dueDate?: string } = {}) {
  return tenant(c, async (db) => {
    const cust = await createCustomer(db, c, { name: "Pat", email: "pat@example.test", phone: null, smsConsent: false, smsConsentSource: null });
    const id = await createInvoice(db, c, {
      customerId: cust, items: [{ description: "Fence", quantityHundredths: 100, unitPriceCents: 400000 }],
      taxRateBps: 0, dueDate: opts.dueDate ?? "2026-12-17", note: null, cardEnabled: opts.cardEnabled ?? true,
    });
    await markSent(db, id);
    return (await getInvoice(db, id))!.invoice;
  });
}

/** Build an event the way Stripe sends it, then verify it through the real signature check. */
function signedEvent(type: string, object: Record<string, unknown>, opts: { account?: string; livemode?: boolean } = {}) {
  const payload = JSON.stringify({
    id: `evt_test_${++n}`, object: "event", type, livemode: opts.livemode ?? false,
    account: opts.account ?? ACCT, created: 1765400000, data: { object },
  });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_test_secret" });
  return stripe.webhooks.constructEvent(payload, header, "whsec_test_secret");
}

function session(invoiceId: string, over: Record<string, unknown> = {}) {
  return {
    id: `cs_test_${++n}`, object: "checkout.session", mode: "payment", amount_total: 400000,
    payment_status: "unpaid", payment_intent: `pi_test_${n}`, client_reference_id: invoiceId,
    metadata: { invoice_id: invoiceId, contractor_id: c, method: "bank" }, ...over,
  };
}

const status = async (id: string) => (await tenant(c, (db) => getInvoice(db, id)))!;

describe("payment page", () => {
  it("offers bank first, card only when allowed, and builds a direct-charge Checkout session", async () => {
    const inv = await sentInvoice();
    const found = (await system((db) => findByToken(db, inv.public_token)))!;
    expect(payState(found.invoice, found.contractor)).toEqual({ kind: "payable", amountDueCents: 400000, methods: ["bank", "card"] });

    const noCard = await sentInvoice({ cardEnabled: false });
    const f2 = (await system((db) => findByToken(db, noCard.public_token)))!;
    expect(payState(f2.invoice, f2.contractor)).toMatchObject({ methods: ["bank"] });

    const params = checkoutParams(found.invoice, found.contractor, "pat@example.test", "bank", 400000);
    expect(params.allowed_payment_method_types).toEqual(["us_bank_account"]);
    expect(params.line_items![0].price_data!.unit_amount).toBe(400000);
    expect(params.metadata).toEqual({ invoice_id: inv.id, contractor_id: c, method: "bank" });
    expect(params.success_url).toBe(`https://pay.example.test/i/${inv.public_token}?checkout=success`);
    expect(checkoutParams(found.invoice, found.contractor, null, "card", 400000).allowed_payment_method_types).toEqual(["card"]);
  });

  it("hides drafts and bad tokens, and blocks payment until Stripe can take charges", async () => {
    expect(await system((db) => findByToken(db, "short"))).toBeNull();
    const draft = await tenant(c, async (db) => {
      const cust = await createCustomer(db, c, { name: "D", email: null, phone: null, smsConsent: false, smsConsentSource: null });
      const id = await createInvoice(db, c, { customerId: cust, items: [{ description: "x", quantityHundredths: 100, unitPriceCents: 100 }], taxRateBps: 0, dueDate: "2026-12-17", note: null, cardEnabled: true });
      return (await getInvoice(db, id))!.invoice;
    });
    expect(await system((db) => findByToken(db, draft.public_token))).toBeNull();
    const inv = await sentInvoice();
    const found = (await system((db) => findByToken(db, inv.public_token)))!;
    expect(payState(found.invoice, { ...found.contractor, charges_enabled: false })).toEqual({ kind: "unavailable" });
    expect(payState(found.invoice, { ...found.contractor, status: "cancelled" })).toEqual({ kind: "closed" });
  });
});

describe("Stripe webhooks", () => {
  it("takes a bank payment from Payment started to Paid, then emails a receipt with the PDF", async () => {
    const inv = await sentInvoice();
    const s = session(inv.id);
    expect((await processStripeEvent(signedEvent("checkout.session.completed", s))).status).toBe("processed");
    let full = await status(inv.id);
    expect(full.invoice.status).toBe("payment_started");
    expect(full.payments[0]).toMatchObject({ method: "bank", status: "processing", amount_cents: 400000 });

    const done = await processStripeEvent(signedEvent("checkout.session.async_payment_succeeded", { ...s, payment_status: "paid" }));
    expect(done.followUps).toEqual([{ kind: "receipt", invoiceId: inv.id, contractorId: c }]);
    full = await status(inv.id);
    expect(full.invoice.status).toBe("paid");
    expect(full.invoice.amount_paid_cents).toBe(400000);
    expect(full.payments).toHaveLength(1);
    expect(full.payments[0].status).toBe("succeeded");

    await runFollowUps(done.followUps);
    const receipt = sentEmails.find((e) => e.kind === "receipt")!;
    expect(receipt.to).toBe("pat@example.test");
    expect(receipt.attachments![0].filename).toBe(`invoice-${inv.number}.pdf`);
    expect(receipt.attachments![0].content.subarray(0, 5).toString()).toBe("%PDF-");
    expect(sentEmails.find((e) => e.kind === "owner_notice")!.to).toBe("abilene@owner.test");
  });

  it("marks card payments Paid straight away", async () => {
    const inv = await sentInvoice();
    const r = await processStripeEvent(signedEvent("checkout.session.completed", session(inv.id, { payment_status: "paid", metadata: { invoice_id: inv.id, method: "card" } })));
    expect(r.followUps).toHaveLength(1);
    const full = await status(inv.id);
    expect(full.invoice.status).toBe("paid");
    expect(full.payments[0].method).toBe("card");
  });

  it("processes a repeated event only once", async () => {
    const inv = await sentInvoice();
    const ev = signedEvent("checkout.session.completed", session(inv.id, { payment_status: "paid" }));
    const [a, b] = await Promise.all([processStripeEvent(ev), processStripeEvent(ev)]);
    expect([a.status, b.status].sort()).toEqual(["duplicate", "processed"]);
    expect((await processStripeEvent(ev)).status).toBe("duplicate");
    const full = await status(inv.id);
    expect(full.invoice.amount_paid_cents).toBe(400000);
    expect(full.payments).toHaveLength(1);
  });

  it("marks a failed bank payment and tells the owner and customer", async () => {
    const inv = await sentInvoice();
    const s = session(inv.id);
    await processStripeEvent(signedEvent("checkout.session.completed", s));
    const r = await processStripeEvent(signedEvent("checkout.session.async_payment_failed", s));
    const full = await status(inv.id);
    expect(full.invoice.status).toBe("payment_failed");
    expect(full.payments[0].status).toBe("failed");
    await runFollowUps(r.followUps);
    expect(sentEmails.map((e) => e.kind).sort()).toEqual(["owner_notice", "reminder"]);
    // The customer can pay again from the same link.
    const found = (await system((db) => findByToken(db, inv.public_token)))!;
    expect(payState(found.invoice, found.contractor).kind).toBe("payable");
  });

  it("ignores an event whose connected account doesn't own the invoice", async () => {
    const inv = await sentInvoice();
    const r = await processStripeEvent(signedEvent("checkout.session.completed", session(inv.id, { payment_status: "paid" }), { account: OTHER_ACCT }));
    expect(r.followUps).toEqual([]);
    expect((await status(inv.id)).invoice.status).toBe("sent");
  });

  it("rejects live-mode events and bad signatures", async () => {
    await expect(processStripeEvent(signedEvent("checkout.session.completed", {}, { livemode: true }))).rejects.toThrow(/test mode only/);
    expect(() => stripe.webhooks.constructEvent("{}", "t=1,v1=bad", "whsec_test_secret")).toThrow();
  });

  it("records refunds and disputes against the payment", async () => {
    const inv = await sentInvoice();
    const s = session(inv.id, { payment_status: "paid" });
    await processStripeEvent(signedEvent("checkout.session.completed", s));
    await processStripeEvent(signedEvent("charge.refunded", { id: "ch_1", object: "charge", payment_intent: s.payment_intent, amount_refunded: 50000 }));
    const d = await processStripeEvent(signedEvent("charge.dispute.created", { id: "dp_1", object: "dispute", payment_intent: s.payment_intent, amount: 350000 }));
    const p = (await status(inv.id)).payments[0];
    expect(p.refunded_cents).toBe(50000);
    expect(p.disputed_at).not.toBeNull();
    expect(d.followUps).toEqual([{ kind: "dispute", invoiceId: inv.id, contractorId: c, amountCents: 350000 }]);
  });

  it("updates charges_enabled from account.updated", async () => {
    await processStripeEvent(signedEvent("account.updated", { id: ACCT, object: "account", charges_enabled: false }));
    const row = await system((db) => db.query(`select charges_enabled from contractors where id = $1`, [c]));
    expect(row.rows[0].charges_enabled).toBe(false);
    await processStripeEvent(signedEvent("account.updated", { id: ACCT, object: "account", charges_enabled: true }));
  });
});

describe("reminders", () => {
  it("sends one reminder on the due date and one 3 days later, then stops", async () => {
    await system((db) => db.query(`update invoices set status = 'void' where status in ('sent','viewed','payment_failed')`));
    const inv = await sentInvoice({ dueDate: "2026-12-10" });
    const at = (d: string) => new Date(`${d}T16:00:00Z`);
    expect((await sendDueReminders(at("2026-12-09"))).sent).toBe(0);
    expect((await sendDueReminders(at("2026-12-10"))).sent).toBe(1);
    expect((await sendDueReminders(at("2026-12-11"))).sent).toBe(0);
    expect((await sendDueReminders(at("2026-12-13"))).sent).toBe(1);
    expect((await sendDueReminders(at("2026-12-20"))).sent).toBe(0);
    expect(sentEmails.filter((e) => e.kind === "reminder" && e.invoiceId === inv.id)).toHaveLength(2);
  });
});

describe("test-mode guard", () => {
  it("refuses live Stripe keys", () => {
    expect(() => assertTestModeKey("sk_live_abc")).toThrow(/test-mode/);
    expect(() => assertTestModeKey("rk_live_abc")).toThrow(/test-mode/);
    expect(() => assertTestModeKey("sk_test_abc")).not.toThrow();
  });
});

