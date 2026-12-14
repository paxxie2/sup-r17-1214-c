const RATE_SCALE = 10000n;
const HALF_SCALE = 5000n;

const roundHalfEven = (magnitude) => {
  const quotient = magnitude / RATE_SCALE;
  const remainder = magnitude % RATE_SCALE;

  if (remainder < HALF_SCALE) {
    return quotient;
  }
  if (remainder > HALF_SCALE) {
    return quotient + 1n;
  }
  return quotient % 2n === 0n ? quotient : quotient + 1n;
};

/**
 * Exact tax rounding for signed invoice adjustments.
 *
 * @param {number} cents signed amount in cents (safe integer)
 * @param {number} basisPoints tax rate in 0..10000 (safe integer)
 * @returns {number|null} nearest cent, ties to even, always positive zero; null for invalid input
 */
export const taxCents = (cents, basisPoints) => {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return null;
  }
  if (basisPoints < 0 || basisPoints > 10000) {
    return null;
  }

  const scaled = BigInt(cents) * BigInt(basisPoints);
  const negative = scaled < 0n;
  const magnitude = negative ? -scaled : scaled;
  const rounded = roundHalfEven(magnitude);

  if (rounded === 0n) {
    return 0;
  }
  return Number(negative ? -rounded : rounded);
};
