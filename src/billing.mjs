// Invoice arithmetic helpers.
//
// All money math in this module is performed with BigInt so that intermediate
// products stay exact even when they exceed Number.MAX_SAFE_INTEGER. No
// floating point rounding is ever applied to a product.

/** Scale of a rate expressed in basis points: 10000 bp === 100%. */
const BASIS_POINT_SCALE = 10000n;

/** Lowest and highest accepted rate, inclusive. */
const MIN_BASIS_POINTS = 0;
const MAX_BASIS_POINTS = 10000;

/**
 * Round an exact non-negative integer product to the nearest multiple of
 * 10000n, resolving exact ties toward the even quotient.
 *
 * The comparison is done on the exact integer distances between the product
 * and its two adjacent multiples of the scale, so no floating point value is
 * involved.
 *
 * @param {bigint} product Non-negative exact product of magnitude and rate.
 * @returns {bigint} The rounded, non-negative number of cents.
 */
function roundHalfToEven(product) {
  const quotient = product / BASIS_POINT_SCALE;
  const remainder = product % BASIS_POINT_SCALE;

  if (remainder === 0n) return quotient;

  const distanceDown = remainder;
  const distanceUp = BASIS_POINT_SCALE - remainder;

  if (distanceDown < distanceUp) return quotient;
  if (distanceDown > distanceUp) return quotient + 1n;

  // Exact tie: pick the even neighbour.
  return quotient % 2n === 0n ? quotient : quotient + 1n;
}

/**
 * Compute the tax, in cents, for a signed invoice adjustment.
 *
 * The result is `cents * basisPoints / 10000` rounded to the nearest whole
 * cent, with exact ties rounded to the even integer. The sign of `cents` is
 * preserved for non-zero results; any result that rounds to zero is returned
 * as positive zero, including for negative-zero input.
 *
 * @param {number} cents Signed amount in cents; must be a safe integer.
 * @param {number} basisPoints Rate in basis points, 0..10000 inclusive;
 *   must be a safe integer.
 * @returns {number|null} The rounded tax in cents, or `null` when either
 *   argument is not a safe integer or the rate is out of range.
 */
export function taxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return null;
  }
  if (basisPoints < MIN_BASIS_POINTS || basisPoints > MAX_BASIS_POINTS) {
    return null;
  }

  // `-0 < 0` is false, so negative zero is treated as a zero magnitude.
  const isNegative = cents < 0;
  const magnitude = BigInt(Math.abs(cents));

  // Exact integer product; may safely exceed Number.MAX_SAFE_INTEGER.
  const product = magnitude * BigInt(basisPoints);
  const rounded = roundHalfToEven(product);

  // Normalise every zero result to positive zero.
  if (rounded === 0n) return 0;

  // The rounded magnitude never exceeds |cents|, so this conversion is exact.
  const magnitudeCents = Number(rounded);
  return isNegative ? -magnitudeCents : magnitudeCents;
}
