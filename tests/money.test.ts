import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeCashPayment,
  computeOrderTotals,
  formatMoney,
  roundHalfUpDiv,
} from "../src/lib/money.ts";

test("mockup pricing: $12.00 + $4.00 = $16.00, 10% tax = $1.60, total = $17.60", () => {
  const result = computeOrderTotals({
    items: [
      { unitPriceCents: 1200, qty: 1, modifierDeltasCents: [] },
      { unitPriceCents: 400, qty: 1, modifierDeltasCents: [] },
    ],
    discountCents: 0,
    taxBps: 1000,
    taxInclusive: false,
    serviceChargeBps: 0,
    discountBeforeTax: true,
  });
  assert.deepEqual(result, {
    subtotalCents: 1600,
    discountCents: 0,
    serviceChargeCents: 0,
    taxCents: 160,
    totalCents: 1760,
  });
  assert.equal(formatMoney(result.totalCents, "USD"), "$17.60");
});

test("half_up rounding rounds .5 upward cleanly", () => {
  assert.equal(roundHalfUpDiv(1, 2), 1);
  assert.equal(roundHalfUpDiv(5, 10), 1);
  assert.equal(roundHalfUpDiv(105 * 1000, 10000), 11);
  assert.equal(roundHalfUpDiv(104 * 1000, 10000), 10);
});

test("discount before tax, modifiers, service charge, and clamped discounts", () => {
  const result = computeOrderTotals({
    items: [{ unitPriceCents: 1000, qty: 2, modifierDeltasCents: [250] }],
    discountCents: 500,
    taxBps: 1000,
    taxInclusive: false,
    serviceChargeBps: 500,
    discountBeforeTax: true,
  });
  // subtotal: (1000+250)*2 = 2500; net: 2000; service 5%: 100; taxable: 2100; tax 10%: 210; total: 2310
  assert.deepEqual(result, {
    subtotalCents: 2500,
    discountCents: 500,
    serviceChargeCents: 100,
    taxCents: 210,
    totalCents: 2310,
  });

  const clamped = computeOrderTotals({
    items: [{ unitPriceCents: 500, qty: 1, modifierDeltasCents: [] }],
    discountCents: 9999,
    taxBps: 1000,
    taxInclusive: false,
    serviceChargeBps: 0,
    discountBeforeTax: true,
  });
  assert.equal(clamped.discountCents, 500);
  assert.equal(clamped.taxCents, 0);
  assert.equal(clamped.totalCents, 0);
});

test("tax-inclusive pricing extracts tax without inflating total", () => {
  const result = computeOrderTotals({
    items: [{ unitPriceCents: 1100, qty: 1, modifierDeltasCents: [] }],
    discountCents: 0,
    taxBps: 1000,
    taxInclusive: true,
    serviceChargeBps: 0,
    discountBeforeTax: true,
  });
  assert.equal(result.totalCents, 1100);
  assert.equal(result.taxCents, 100);
});

test("cash payment handles partial tender, exact closing, over-tender change, and rejects invalid inputs", () => {
  assert.deepEqual(computeCashPayment(1760, 1000), {
    amountCents: 1000,
    tenderedCents: 1000,
    changeCents: 0,
    closesOrder: false,
  });
  assert.deepEqual(computeCashPayment(760, 2000), {
    amountCents: 760,
    tenderedCents: 2000,
    changeCents: 1240,
    closesOrder: true,
  });
  assert.throws(() => computeCashPayment(1000, 0), RangeError);
  assert.throws(() => computeCashPayment(1000, -50), RangeError);
  assert.throws(() => computeCashPayment(0, 100), RangeError);
});
