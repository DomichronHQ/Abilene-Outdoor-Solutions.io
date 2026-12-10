import { describe, expect, it } from "vitest";
import { computeTotals, formatCents, lineTotalCents, parseDollarsToCents, parsePercentToBps, parseQuantityHundredths, taxCents } from "../lib/money";

describe("money", () => {
  it("parses dollars to integer cents", () => {
    expect(parseDollarsToCents("4,000")).toBe(400000);
    expect(parseDollarsToCents("$12.5")).toBe(1250);
    expect(parseDollarsToCents("0.07")).toBe(7);
    expect(parseDollarsToCents("1.234")).toBeNull();
    expect(parseDollarsToCents("-5")).toBeNull();
    expect(parseDollarsToCents("abc")).toBeNull();
  });
  it("parses quantities and percentages", () => {
    expect(parseQuantityHundredths("120")).toBe(12000);
    expect(parseQuantityHundredths("2.5")).toBe(250);
    expect(parseQuantityHundredths("0")).toBeNull();
    expect(parsePercentToBps("8.25")).toBe(825);
    expect(parsePercentToBps("")).toBe(0);
    expect(parsePercentToBps("101")).toBeNull();
  });
  it("computes line totals and tax with half-up rounding, never floats in storage", () => {
    expect(lineTotalCents(12000, 3333)).toBe(399960); // 120 ft × $33.33
    expect(lineTotalCents(150, 333)).toBe(500); // 1.5 × $3.33 = 4.995 → $5.00
    expect(taxCents(10000, 825)).toBe(825);
    expect(taxCents(1, 5000)).toBe(1); // 0.5¢ rounds up
    expect(computeTotals([{ quantityHundredths: 100, unitPriceCents: 400000 }], 825)).toEqual({
      subtotalCents: 400000,
      taxCents: 33000,
      totalCents: 433000,
    });
    expect(formatCents(400000)).toBe("$4,000.00");
  });
});
