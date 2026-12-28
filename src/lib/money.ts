export interface PricedOrderLine {
  unitPriceCents: number;
  qty: number;
  modifierDeltasCents: readonly number[];
}

export interface OrderPricingInput {
  items: readonly PricedOrderLine[];
  discountCents: number;
  taxBps: number;
  taxInclusive: boolean;
  serviceChargeBps: number;
  discountBeforeTax: boolean;
}

export interface OrderPricingResult {
  subtotalCents: number;
  discountCents: number;
  serviceChargeCents: number;
  taxCents: number;
  totalCents: number;
}

export interface CashPaymentResult {
  amountCents: number;
  tenderedCents: number;
  changeCents: number;
  closesOrder: boolean;
}

function assertSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer`);
  }
}

/**
 * Performs integer half-up division without floating-point rounding drift.
 */
export function roundHalfUpDiv(numerator: number, denominator: number): number {
  assertSafeInteger(numerator, "numerator");
  assertSafeInteger(denominator, "denominator");
  if (denominator <= 0) {
    throw new RangeError("denominator must be positive");
  }
  const sign = numerator < 0 ? -1 : 1;
  const absNum = Math.abs(numerator);
  const quotient = Math.floor((absNum * 2 + denominator) / (2 * denominator));
  return sign * quotient;
}

export function computeBps(amountCents: number, bps: number): number {
  assertSafeInteger(amountCents, "amountCents");
  assertSafeInteger(bps, "bps");
  if (bps < 0 || bps > 10000) {
    throw new RangeError("bps must be between 0 and 10000");
  }
  return roundHalfUpDiv(amountCents * bps, 10000);
}

export function computeOrderTotals(input: OrderPricingInput): OrderPricingResult {
  let subtotalCents = 0;
  for (const line of input.items) {
    assertSafeInteger(line.unitPriceCents, "unitPriceCents");
    assertSafeInteger(line.qty, "qty");
    if (line.unitPriceCents < 0 || line.qty <= 0) {
      throw new RangeError("line price must be non-negative and qty positive");
    }
    let lineUnit = line.unitPriceCents;
    for (const delta of line.modifierDeltasCents) {
      assertSafeInteger(delta, "modifierDeltaCents");
      lineUnit += delta;
    }
    if (lineUnit < 0) {
      throw new RangeError("effective line unit price cannot be negative");
    }
    subtotalCents += lineUnit * line.qty;
  }

  assertSafeInteger(input.discountCents, "discountCents");
  const discountCents = Math.min(Math.max(0, input.discountCents), subtotalCents);

  if (input.discountBeforeTax) {
    const netBase = subtotalCents - discountCents;
    const serviceChargeCents = computeBps(netBase, input.serviceChargeBps);
    const taxableBase = netBase + serviceChargeCents;
    if (input.taxInclusive) {
      const exTax = roundHalfUpDiv(taxableBase * 10000, 10000 + input.taxBps);
      return {
        subtotalCents,
        discountCents,
        serviceChargeCents,
        taxCents: taxableBase - exTax,
        totalCents: taxableBase,
      };
    }
    const taxCents = computeBps(taxableBase, input.taxBps);
    return {
      subtotalCents,
      discountCents,
      serviceChargeCents,
      taxCents,
      totalCents: taxableBase + taxCents,
    };
  }

  const serviceChargeCents = computeBps(subtotalCents, input.serviceChargeBps);
  const taxableBase = subtotalCents + serviceChargeCents;
  if (input.taxInclusive) {
    const exTax = roundHalfUpDiv(taxableBase * 10000, 10000 + input.taxBps);
    const clampedDiscount = Math.min(discountCents, taxableBase);
    return {
      subtotalCents,
      discountCents: clampedDiscount,
      serviceChargeCents,
      taxCents: taxableBase - exTax,
      totalCents: taxableBase - clampedDiscount,
    };
  }
  const taxCents = computeBps(taxableBase, input.taxBps);
  const gross = taxableBase + taxCents;
  const clampedDiscount = Math.min(discountCents, gross);
  return {
    subtotalCents,
    discountCents: clampedDiscount,
    serviceChargeCents,
    taxCents,
    totalCents: gross - clampedDiscount,
  };
}

/**
 * Calculates cash payment application and change. Over-tender is allowed only on the closing tender.
 */
export function computeCashPayment(
  remainingCents: number,
  tenderedCents: number
): CashPaymentResult {
  assertSafeInteger(remainingCents, "remainingCents");
  assertSafeInteger(tenderedCents, "tenderedCents");
  if (remainingCents <= 0) {
    throw new RangeError("remainingCents must be positive");
  }
  if (tenderedCents <= 0) {
    throw new RangeError("tenderedCents must be positive");
  }
  if (tenderedCents < remainingCents) {
    return {
      amountCents: tenderedCents,
      tenderedCents,
      changeCents: 0,
      closesOrder: false,
    };
  }
  return {
    amountCents: remainingCents,
    tenderedCents,
    changeCents: tenderedCents - remainingCents,
    closesOrder: true,
  };
}

export function formatMoney(
  cents: number,
  currency = "USD",
  locale = "en-US"
): string {
  assertSafeInteger(cents, "cents");
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
