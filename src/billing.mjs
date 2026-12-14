const SCALE = 10000n;

/**
 * Exact tax rounding for signed invoice adjustments.
 *
 * Returns the number of cents nearest to `cents * basisPoints / 10000`, with
 * exact ties rounded to the even integer. All intermediate arithmetic is done
 * with BigInt integers, so results stay exact even when the product exceeds
 * Number.MAX_SAFE_INTEGER. Every zero result is positive zero.
 *
 * @param {number} cents Signed amount in cents (safe integer).
 * @param {number} basisPoints Rate in 0..10000 (safe integer).
 * @returns {number|null} Rounded tax in cents, or null for invalid input.
 */
export function taxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) return null;
  if (basisPoints < 0 || basisPoints > 10000) return null;

  // Work on the magnitude so that rounding is symmetric; Math.abs(-0) is 0.
  const scaled = BigInt(Math.abs(cents)) * BigInt(basisPoints);

  let quotient = scaled / SCALE;
  const remainder = scaled % SCALE;
  const doubled = remainder * 2n;

  // Round to nearest; on an exact tie take the even quotient.
  if (doubled > SCALE || (doubled === SCALE && quotient % 2n === 1n)) {
    quotient += 1n;
  }

  // quotient <= |cents| because basisPoints <= 10000, so it is always safe.
  if (quotient === 0n) return 0;

  const rounded = Number(quotient);
  return cents < 0 ? -rounded : rounded;
}
