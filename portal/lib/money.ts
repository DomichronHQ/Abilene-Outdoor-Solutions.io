/** All money is integer cents. Quantities have at most 2 decimals. */

export function formatCents(cents: number | bigint | string): string {
  const n = Number(cents);
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n / 100);
}

/** Parse a user-typed dollar amount ("4,000", "$12.5") into cents. Returns null if invalid. */
export function parseDollarsToCents(input: string): number | null {
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Parse a quantity like "120" or "2.5" into hundredths. Returns null if invalid or zero. */
export function parseQuantityHundredths(input: string): number | null {
  const cleaned = input.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const h = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return h > 0 && Number.isSafeInteger(h) ? h : null;
}

/** Line total in cents: quantity (hundredths) × unit price, rounded half up to the cent. */
export function lineTotalCents(quantityHundredths: number, unitPriceCents: number): number {
  return Math.floor((quantityHundredths * unitPriceCents + 50) / 100);
}

/** Tax in cents from a rate in basis points (825 = 8.25%), rounded half up. */
export function taxCents(subtotalCents: number, rateBps: number): number {
  return Math.floor((subtotalCents * rateBps + 5000) / 10000);
}

export function computeTotals(items: { quantityHundredths: number; unitPriceCents: number }[], taxRateBps: number) {
  const subtotal = items.reduce((sum, i) => sum + lineTotalCents(i.quantityHundredths, i.unitPriceCents), 0);
  const tax = taxCents(subtotal, taxRateBps);
  return { subtotalCents: subtotal, taxCents: tax, totalCents: subtotal + tax };
}

/** "8.25" -> 825 basis points. */
export function parsePercentToBps(input: string): number | null {
  const cleaned = input.replace(/[%\s]/g, "");
  if (cleaned === "") return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return bps <= 10000 ? bps : null;
}

export function formatQuantity(q: string | number): string {
  const n = Number(q);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
}
