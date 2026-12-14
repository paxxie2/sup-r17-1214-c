// Invoice arithmetic helpers.
//
// All intermediate products are computed with BigInt so that they stay exact
// even when they exceed Number.MAX_SAFE_INTEGER. No floating-point rounding is
// ever applied to the product.

const RATE_DIVISOR = 10000n;
const MAX_BASIS_POINTS = 10000;

/**
 * Compute the tax amount in cents for a signed invoice adjustment.
 *
 * The result is the number of cents nearest to `cents * basisPoints / 10000`,
 * with exact ties rounded to the even integer. The returned value is always
 * positive zero when the rounded amount is zero.
 *
 * @param {number} cents Signed amount in cents; must be a safe integer.
 * @param {number} basisPoints Rate in basis points, an integer in 0..10000.
 * @returns {number|null} The rounded tax in cents, or null for invalid input.
 */
export function taxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return null;
  }
  if (basisPoints < 0 || basisPoints > MAX_BASIS_POINTS) {
    return null;
  }

  // Work on the magnitude in exact integer arithmetic.
  const magnitude = BigInt(Math.abs(cents)) * BigInt(basisPoints);
  const quotient = magnitude / RATE_DIVISOR;
  const remainder = magnitude % RATE_DIVISOR;

  // Compare the exact distance to the adjacent multiples of 10000:
  // remainder vs. (10000 - remainder). Twice the remainder avoids fractions.
  const twiceRemainder = remainder * 2n;

  let rounded;
  if (twiceRemainder > RATE_DIVISOR) {
    rounded = quotient + 1n;
  } else if (twiceRemainder < RATE_DIVISOR) {
    rounded = quotient;
  } else {
    // Exact tie: round half to even.
    rounded = quotient % 2n === 0n ? quotient : quotient + 1n;
  }

  // Every zero result is normalized to positive zero.
  if (rounded === 0n) {
    return 0;
  }

  // The rounded magnitude never exceeds |cents| (rate <= 10000), so this
  // conversion back to a Number is exact.
  const value = Number(rounded);

  // `cents < 0` is false for negative zero, so -0 input yields a positive result.
  return cents < 0 ? -value : value;
}
