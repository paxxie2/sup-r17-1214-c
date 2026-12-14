const RATE_DIVISOR = 10000n;

/**
 * Invoice arithmetic: exact tax rounding for signed cent amounts.
 *
 * @param {number} cents Signed amount in cents; must be a safe integer.
 * @param {number} basisPoints Tax rate in basis points, 0..10000 inclusive.
 * @returns {number|null} Tax in cents rounded to nearest, ties to even,
 *   always positive zero when the result is zero; null for invalid input.
 */
export function taxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) return null;
  if (basisPoints < 0 || basisPoints > 10000) return null;

  // Exact integer arithmetic: the product can exceed Number.MAX_SAFE_INTEGER.
  const scaled = BigInt(Math.abs(cents)) * BigInt(basisPoints);

  let quotient = scaled / RATE_DIVISOR;
  const remainder = scaled % RATE_DIVISOR;
  const twiceRemainder = remainder * 2n;

  if (
    twiceRemainder > RATE_DIVISOR ||
    (twiceRemainder === RATE_DIVISOR && quotient % 2n === 1n)
  ) {
    quotient += 1n;
  }

  // Any zero outcome (including -0 input or a rounded-away tiny refund) is positive zero.
  if (quotient === 0n) return 0;

  const magnitude = Number(quotient);
  return cents < 0 ? -magnitude : magnitude;
}
