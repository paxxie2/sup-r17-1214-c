const SCALE = 10000n;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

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

/**
 * Invoice total in cents: the signed principal plus its rounded tax.
 *
 * Input is validated with Number.isSafeInteger before any BigInt conversion.
 * The total is computed exactly in BigInt and is only converted back to a
 * number when it lies inside the inclusive bounds +/-Number.MAX_SAFE_INTEGER;
 * any total beyond those bounds returns null. Every zero total is positive
 * zero, so a negative zero principal still yields +0.
 *
 * @param {number} cents Signed amount in cents (safe integer).
 * @param {number} basisPoints Rate in 0..10000 (safe integer).
 * @returns {number|null} Exact invoice total in cents, or null for invalid
 *   input or a total outside the safe integer range.
 */
export function invoiceCents(cents, basisPoints) {
  const tax = taxCents(cents, basisPoints);
  if (tax === null) return null;

  // Exact integer sum; the safe-range check happens on the exact total.
  const total = BigInt(cents) + BigInt(tax);
  if (total > MAX_SAFE || total < -MAX_SAFE) return null;

  return total === 0n ? 0 : Number(total);
}

/**
 * Invoice total for a nonempty array of signed cent amounts.
 *
 * Every line is rounded on its own with `invoiceCents`, so each line keeps its
 * principal and its own tie-to-even tax. The rounded line totals are then
 * accumulated in order as exact BigInt integers. The running total is checked
 * against the inclusive bounds +/-Number.MAX_SAFE_INTEGER after every line, so
 * an intermediate overflow returns null even when later lines would bring the
 * final sum back into range. A null line total (invalid line, invalid rate or
 * unsafe per-line total) short-circuits the whole call to null.
 *
 * @param {number[]} lines Nonempty array of signed amounts in cents.
 * @param {number} basisPoints Rate in 0..10000 (safe integer).
 * @returns {number|null} Exact summed invoice total in cents, or null for an
 *   invalid array, an invalid line or rate, or any unsafe partial total.
 */
export function invoiceLines(lines, basisPoints) {
  if (!Array.isArray(lines) || lines.length === 0) return null;
  if (!Number.isSafeInteger(basisPoints)) return null;
  if (basisPoints < 0 || basisPoints > 10000) return null;

  let total = 0n;

  for (const line of lines) {
    // Validate every line before any BigInt conversion happens downstream.
    if (!Number.isSafeInteger(line)) return null;

    const lineTotal = invoiceCents(line, basisPoints);
    if (lineTotal === null) return null;

    total += BigInt(lineTotal);

    // Inclusive business boundary, evaluated on the exact running sum.
    if (total > MAX_SAFE || total < -MAX_SAFE) return null;
  }

  return total === 0n ? 0 : Number(total);
}

/**
 * Line count and invoice total for a nonempty array of signed cent amounts.
 *
 * Delegates to `invoiceLines` exactly once and reuses that single result: when
 * it is null (invalid array, invalid line or rate, or any unsafe partial
 * total) this returns null, so `lines.length` is only read for input that
 * `invoiceLines` already accepted as a nonempty array. No additional
 * validation and no re-rounding is performed.
 *
 * @param {number[]} lines Nonempty array of signed amounts in cents.
 * @param {number} basisPoints Rate in 0..10000 (safe integer).
 * @returns {{count: number, total: number}|null} Summary with the number of
 *   lines and the exact summed invoice total, or null when the lines or rate
 *   are invalid or any partial total is unsafe.
 */
export function invoiceSummary(lines, basisPoints) {
  const total = invoiceLines(lines, basisPoints);
  if (total === null) return null;

  return { count: lines.length, total };
}
