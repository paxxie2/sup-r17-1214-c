export const add = (a, b) => a + b;

const RATE_SCALE = 10000n;
const MAX_BASIS_POINTS = 10000;

const isSafeIntegerNumber = (value) =>
  typeof value === 'number' && Number.isSafeInteger(value);

/**
 * Compute the tax in cents for an amount in cents and a rate in basis points.
 *
 * Only safe integer numbers are accepted: `cents` may be any signed safe
 * integer and `basisPoints` must be within 0..10000. Anything else returns
 * `null`. The result is the number of cents nearest to
 * `cents * basisPoints / 10000`, with exact ties rounded to the even integer.
 * All arithmetic is done with BigInt so it stays exact even when the
 * intermediate product exceeds Number.MAX_SAFE_INTEGER. A zero result is
 * always positive zero.
 *
 * @param {number} cents Signed amount in cents.
 * @param {number} basisPoints Rate in basis points (10000 = 100%).
 * @returns {number|null} Tax in cents, or null for invalid input.
 */
export function taxCents(cents, basisPoints) {
  if (!isSafeIntegerNumber(cents) || !isSafeIntegerNumber(basisPoints)) {
    return null;
  }
  if (basisPoints < 0 || basisPoints > MAX_BASIS_POINTS) {
    return null;
  }

  const product = BigInt(cents) * BigInt(basisPoints);
  const quotient = product / RATE_SCALE; // truncates toward zero
  const remainder = product % RATE_SCALE; // keeps the sign of the product
  const magnitude = remainder < 0n ? -remainder : remainder;
  const direction = product < 0n ? -1n : 1n;

  let rounded = quotient;
  if (magnitude * 2n > RATE_SCALE) {
    rounded += direction; // strictly above half: away from zero
  } else if (magnitude * 2n === RATE_SCALE && quotient % 2n !== 0n) {
    rounded += direction; // exact tie with odd quotient: to the even neighbour
  }

  // |rounded| <= |cents| because the rate is at most 100%, so the conversion
  // back to Number is always exact and stays within the safe integer range.
  return rounded === 0n ? 0 : Number(rounded);
}
