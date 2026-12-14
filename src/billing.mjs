const RATE_SCALE = 10000n;

export function taxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) return null;
  if (basisPoints < 0 || basisPoints > 10000) return null;

  const product = BigInt(cents) * BigInt(basisPoints);
  const negative = product < 0n;
  const magnitude = negative ? -product : product;

  const quotient = magnitude / RATE_SCALE;
  const twiceRemainder = (magnitude % RATE_SCALE) * 2n;

  let rounded = quotient;
  if (twiceRemainder > RATE_SCALE) {
    rounded = quotient + 1n;
  } else if (twiceRemainder === RATE_SCALE && quotient % 2n === 1n) {
    rounded = quotient + 1n;
  }

  if (rounded === 0n) return 0;

  const value = Number(rounded);
  return negative ? -value : value;
}
