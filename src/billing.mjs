// Invoice arithmetic: exact tax rounding for signed cent amounts.

const RATE_SCALE = 10000n;
const MAX_BASIS_POINTS = 10000;

/**
 * Compute the tax in cents for a signed amount, rounded to the nearest cent
 * with exact ties rounded to the even integer.
 *
 * All intermediate arithmetic is done with BigInt, so the scaled product stays
 * exact even when it exceeds Number.MAX_SAFE_INTEGER.
 *
 * @param {number} cents Signed amount in cents; must be a safe integer.
 * @param {number} basisPoints Rate in 0..10000 inclusive; must be a safe integer.
 * @returns {number|null} Tax in cents (always positive zero when zero),
 *   or null when the arguments are invalid.
 */
export function taxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return null;
  }
  if (basisPoints < 0 || basisPoints > MAX_BASIS_POINTS) {
    return null;
  }

  const negative = cents < 0;
  const magnitude = BigInt(Math.abs(cents));
  const product = magnitude * BigInt(basisPoints);

  let quotient = product / RATE_SCALE;
  const remainder = product % RATE_SCALE;
  const doubled = remainder * 2n;

  if (doubled > RATE_SCALE || (doubled === RATE_SCALE && quotient % 2n === 1n)) {
    quotient += 1n;
  }

  if (quotient === 0n) {
    return 0;
  }

  return Number(negative ? -quotient : quotient);
}
