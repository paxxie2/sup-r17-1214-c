/**
 * Invoice arithmetic.
 *
 * All intermediate work is done with BigInt integers so that the scaled
 * product stays exact even when it exceeds Number.MAX_SAFE_INTEGER.
 */

const SCALE = 10000n;
const TWO = 2n;
const MAX_BASIS_POINTS = 10000;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Compute the tax for a signed amount of cents at a rate given in basis points.
 *
 * The result is the number of cents nearest to `cents * basisPoints / 10000`,
 * with exact ties rounded to the even integer. Zero results are always
 * returned as positive zero.
 *
 * @param {number} cents Signed amount in cents; must be a safe integer.
 * @param {number} basisPoints Rate in basis points, 0..10000 inclusive.
 * @returns {number|null} The rounded tax in cents, or null for invalid input.
 */
export function taxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) return null;
  if (basisPoints < 0 || basisPoints > MAX_BASIS_POINTS) return null;

  const negative = cents < 0;
  const magnitude = Math.abs(cents);

  // Exact integer product; may exceed Number.MAX_SAFE_INTEGER.
  const product = BigInt(magnitude) * BigInt(basisPoints);
  const quotient = product / SCALE;
  const remainder = product % SCALE;

  // Compare the exact distance to the adjacent multiples of 10000 by
  // comparing twice the remainder against the scale; equality is a tie.
  const twiceRemainder = remainder * TWO;
  const roundUp =
    twiceRemainder > SCALE || (twiceRemainder === SCALE && quotient % TWO === 1n);
  const rounded = roundUp ? quotient + 1n : quotient;

  // Normalize every zero result (including a -0 input) to positive zero.
  if (rounded === 0n) return 0;

  const result = Number(rounded);
  return negative ? -result : result;
}

/**
 * Compute an invoice total: the signed amount of cents plus its tax.
 *
 * The total is formed with exact integer arithmetic and is only returned when
 * it fits the inclusive safe-integer range; otherwise null is returned. A zero
 * total is always returned as positive zero.
 *
 * @param {number} cents Signed amount in cents; must be a safe integer.
 * @param {number} basisPoints Rate in basis points, 0..10000 inclusive.
 * @returns {number|null} The invoice total in cents, or null for invalid input
 *   or an unsafe total.
 */
export function invoiceCents(cents, basisPoints) {
  const tax = taxCents(cents, basisPoints);
  if (tax === null) return null;

  // Exact integer sum; never relies on floating point addition.
  const total = BigInt(cents) + BigInt(tax);

  // The business boundary is inclusive: the safe bounds themselves are valid.
  if (total > MAX_SAFE || total < -MAX_SAFE) return null;

  // Normalize every zero total (including a -0 input) to positive zero.
  if (total === 0n) return 0;

  return Number(total);
}
