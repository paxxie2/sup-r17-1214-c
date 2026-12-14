export const add = (a, b) => a + b;

const RATE_SCALE = 10000n;

export const taxCents = (cents, basisPoints) => {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return null;
  }
  if (basisPoints < 0 || basisPoints > 10000) {
    return null;
  }

  // Exact integer arithmetic: the product can exceed Number.MAX_SAFE_INTEGER.
  const product = BigInt(Math.abs(cents)) * BigInt(basisPoints);

  let quotient = product / RATE_SCALE;
  const remainder = product % RATE_SCALE;
  const twiceRemainder = remainder * 2n;

  if (twiceRemainder > RATE_SCALE || (twiceRemainder === RATE_SCALE && quotient % 2n === 1n)) {
    quotient += 1n;
  }

  const magnitude = Number(quotient);
  const signed = cents < 0 ? -magnitude : magnitude;
  return signed === 0 ? 0 : signed;
};
