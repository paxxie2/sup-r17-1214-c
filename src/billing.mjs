const RATE_SCALE = 10000n;
const HALF_SCALE = 5000n;
const MAX_BASIS_POINTS = 10000;

/**
 * Invoice arithmetic: exact tax rounding for signed cent adjustments.
 *
 * Accepts safe integer numbers only: signed cents and a rate in basis points
 * within 0..10000 inclusive. Returns null for anything else.
 *
 * The scaled product is computed with BigInt so the intermediate value stays
 * exact even when it exceeds Number.MAX_SAFE_INTEGER; no floating point
 * rounding of the product is involved. The absolute product is rounded to the
 * nearest multiple of 10000 by comparing the exact remainder against the half
 * distance, and exact ties go to the even quotient. The original sign is then
 * restored and any zero result is normalized to positive zero.
 */
export function taxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return null;
  }
  if (basisPoints < 0 || basisPoints > MAX_BASIS_POINTS) {
    return null;
  }

  const product = BigInt(cents) * BigInt(basisPoints);
  const negative = product < 0n;
  const magnitude = negative ? -product : product;

  let quotient = magnitude / RATE_SCALE;
  const remainder = magnitude % RATE_SCALE;

  if (remainder > HALF_SCALE) {
    quotient += 1n;
  } else if (remainder === HALF_SCALE && quotient % 2n === 1n) {
    quotient += 1n;
  }

  if (quotient === 0n) {
    return 0;
  }

  const signed = negative ? -quotient : quotient;
  return Number(signed);
}
