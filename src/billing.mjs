const RATE_SCALE = 10000n;
const MAX_BASIS_POINTS = 10000;

export const taxCents = (cents, basisPoints) => {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return null;
  }
  if (basisPoints < 0 || basisPoints > MAX_BASIS_POINTS) {
    return null;
  }

  // Exact integer arithmetic: the product can exceed Number.MAX_SAFE_INTEGER.
  const product = BigInt(cents) * BigInt(basisPoints);
  const negative = product < 0n;
  const magnitude = negative ? -product : product;

  const quotient = magnitude / RATE_SCALE;
  const remainder = magnitude % RATE_SCALE;
  const twiceRemainder = remainder * 2n;

  let rounded = quotient;
  if (twiceRemainder > RATE_SCALE) {
    rounded = quotient + 1n;
  } else if (twiceRemainder === RATE_SCALE && quotient % 2n === 1n) {
    // Exact tie: round to the even neighbour.
    rounded = quotient + 1n;
  }

  if (rounded === 0n) {
    // Never leak a negative zero, whatever the sign of the input.
    return 0;
  }

  const value = Number(rounded);
  return negative ? -value : value;
};
