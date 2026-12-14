import assert from 'node:assert/strict';
import test from 'node:test';

import { add, taxCents } from '../src/math.mjs';
import { taxCents as billingTaxCents } from '../src/billing.mjs';

const DENOMINATOR = 10000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const POWER_OF_TWO_52 = 2 ** 52;

/**
 * Independent exact reference for taxCents.
 *
 * It never calls the implementation: the absolute scaled product is built with
 * BigInt, its exact distances to the adjacent multiples of 10000 are compared,
 * the even quotient wins an exact tie, the sign is restored afterwards and every
 * zero result is normalised to positive zero.
 */
function referenceTaxCents(cents, basisPoints) {
  const magnitude = BigInt(Math.abs(cents)) * BigInt(basisPoints);
  const lowerMultiple = (magnitude / DENOMINATOR) * DENOMINATOR;
  const upperMultiple = lowerMultiple + DENOMINATOR;
  const distanceToLower = magnitude - lowerMultiple;
  const distanceToUpper = upperMultiple - magnitude;

  let quotient;
  if (distanceToLower < distanceToUpper) {
    quotient = lowerMultiple / DENOMINATOR;
  } else if (distanceToUpper < distanceToLower) {
    quotient = upperMultiple / DENOMINATOR;
  } else {
    const lowerQuotient = lowerMultiple / DENOMINATOR;
    const upperQuotient = upperMultiple / DENOMINATOR;
    quotient = lowerQuotient % 2n === 0n ? lowerQuotient : upperQuotient;
  }

  if (quotient === 0n) {
    return 0;
  }

  const signed = cents < 0 ? -quotient : quotient;
  return Number(signed);
}

function assertPositiveZero(actual, message) {
  assert.ok(Object.is(actual, 0), message);
  assert.equal(Object.is(actual, -0), false, message);
}

function assertMatchesReference(cents, basisPoints) {
  const expected = referenceTaxCents(cents, basisPoints);
  const actual = taxCents(cents, basisPoints);
  const label = `taxCents(${cents}, ${basisPoints})`;

  assert.equal(typeof actual, 'number', `${label} must return a number`);
  assert.ok(Number.isSafeInteger(actual), `${label} must return a safe integer, got ${actual}`);
  assert.equal(actual, expected, `${label} expected ${expected} but got ${actual}`);
  if (expected === 0) {
    assertPositiveZero(actual, `${label} must return positive zero`);
  }
  return actual;
}

test('public interface re-exports the same taxCents function object', () => {
  assert.equal(typeof taxCents, 'function');
  assert.equal(typeof billingTaxCents, 'function');
  assert.strictEqual(taxCents, billingTaxCents);
  assert.equal(add(2, 3), 5);
});

test('half ties round to the even integer in both directions for charges', () => {
  assertPositiveZero(taxCents(1, 5000), '1 cent at 5000 bp is a tie that rounds down to +0');
  assert.equal(taxCents(3, 5000), 2);
  assert.equal(taxCents(5, 5000), 2);
  assert.equal(taxCents(7, 5000), 4);
  assertPositiveZero(taxCents(2, 2500), '2 cents at 2500 bp is a tie between 0 and 1');
  assert.equal(taxCents(6, 2500), 2);
  assert.equal(taxCents(10, 2500), 2);
  assert.equal(taxCents(14, 2500), 4);

  const cases = [
    [1, 5000],
    [3, 5000],
    [5, 5000],
    [7, 5000],
    [2, 2500],
    [6, 2500],
    [10, 2500],
    [14, 2500],
  ];
  for (const [cents, basisPoints] of cases) {
    assertMatchesReference(cents, basisPoints);
  }
});

test('half ties round to the even integer in both directions for refunds', () => {
  assertPositiveZero(taxCents(-1, 5000), '-1 cent at 5000 bp is a tie that rounds to +0');
  assert.equal(taxCents(-3, 5000), -2);
  assert.equal(taxCents(-5, 5000), -2);
  assert.equal(taxCents(-7, 5000), -4);
  assertPositiveZero(taxCents(-2, 2500), '-2 cents at 2500 bp is a tie between 0 and -1');
  assert.equal(taxCents(-6, 2500), -2);
  assert.equal(taxCents(-10, 2500), -2);
  assert.equal(taxCents(-14, 2500), -4);

  const cases = [
    [-1, 5000],
    [-3, 5000],
    [-5, 5000],
    [-7, 5000],
    [-2, 2500],
    [-6, 2500],
    [-10, 2500],
    [-14, 2500],
  ];
  for (const [cents, basisPoints] of cases) {
    assertMatchesReference(cents, basisPoints);
  }
});

test('tiny refunds round exactly and never produce negative zero', () => {
  assertPositiveZero(taxCents(-1, 1), '-1 cent at 1 bp is far below half a cent');
  assertPositiveZero(taxCents(-1, 4999), '-1 cent at 4999 bp is just below half a cent');
  assertPositiveZero(taxCents(-1, 5000), '-1 cent at 5000 bp is an exact tie with zero');
  assert.equal(taxCents(-1, 5001), -1);
  assert.equal(taxCents(-1, 9999), -1);
  assert.equal(taxCents(-1, 10000), -1);
  assertPositiveZero(taxCents(-3, 1), '-3 cents at 1 bp rounds to zero');
  assertPositiveZero(taxCents(-49, 1), '-49 cents at 1 bp rounds to zero');
  assertPositiveZero(taxCents(-50, 1), '-50 cents at 1 bp rounds to zero');
  assertPositiveZero(taxCents(-5000, 1), '-5000 cents at 1 bp is a tie between 0 and -1');
  assert.equal(taxCents(-15000, 1), -2);

  const cases = [
    [-1, 1],
    [-1, 4999],
    [-1, 5000],
    [-1, 5001],
    [-1, 9999],
    [-1, 10000],
    [-3, 1],
    [-49, 1],
    [-50, 1],
    [-5000, 1],
    [-15000, 1],
  ];
  for (const [cents, basisPoints] of cases) {
    assertMatchesReference(cents, basisPoints);
  }
});

test('a zero rate always yields positive zero', () => {
  assertPositiveZero(taxCents(123456789, 0), 'positive cents at rate 0');
  assertPositiveZero(taxCents(-123456789, 0), 'negative cents at rate 0');
  assertPositiveZero(taxCents(MAX_SAFE, 0), 'largest safe integer at rate 0');
  assertPositiveZero(taxCents(-MAX_SAFE, 0), 'largest negative safe integer at rate 0');
  assertPositiveZero(taxCents(0, 0), 'zero cents at rate 0');
  assertPositiveZero(taxCents(-0, 0), 'negative zero cents at rate 0');

  for (const cents of [0, -0, 1, -1, 9999, -9999, MAX_SAFE, -MAX_SAFE]) {
    assertMatchesReference(cents, 0);
  }
});

test('negative zero input is valid and normalises to positive zero', () => {
  assert.ok(Number.isSafeInteger(-0), 'negative zero is a safe integer');
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    const result = taxCents(-0, basisPoints);
    assertPositiveZero(result, `taxCents(-0, ${basisPoints}) must be positive zero`);
  }
  assertPositiveZero(taxCents(0, 5000), 'positive zero input stays positive zero');
  assert.equal(taxCents(-0, 10000), 0);
});

test('largest safe integer at rates 9999 and 10000 in both signs', () => {
  for (const cents of [MAX_SAFE, -MAX_SAFE]) {
    for (const basisPoints of [9999, 10000]) {
      assertMatchesReference(cents, basisPoints);
    }
  }

  assert.equal(taxCents(MAX_SAFE, 10000), MAX_SAFE);
  assert.equal(taxCents(-MAX_SAFE, 10000), -MAX_SAFE);

  const positive = taxCents(MAX_SAFE, 9999);
  const negative = taxCents(-MAX_SAFE, 9999);
  assert.ok(positive > 0 && positive < MAX_SAFE, '9999 bp must reduce the magnitude');
  assert.equal(negative, -positive, 'the sign must be restored exactly');
});

test('2**52 at rates 9999 and 10000 in both signs', () => {
  for (const cents of [POWER_OF_TWO_52, -POWER_OF_TWO_52]) {
    for (const basisPoints of [9999, 10000]) {
      assertMatchesReference(cents, basisPoints);
    }
  }

  assert.equal(taxCents(POWER_OF_TWO_52, 10000), POWER_OF_TWO_52);
  assert.equal(taxCents(-POWER_OF_TWO_52, 10000), -POWER_OF_TWO_52);

  const positive = taxCents(POWER_OF_TWO_52, 9999);
  const negative = taxCents(-POWER_OF_TWO_52, 9999);
  assert.ok(positive > 0 && positive < POWER_OF_TWO_52, '9999 bp must reduce the magnitude');
  assert.equal(negative, -positive, 'the sign must be restored exactly');
});

test('exact arithmetic survives intermediate products beyond Number.MAX_SAFE_INTEGER', () => {
  const scaledProduct = BigInt(MAX_SAFE) * 9999n;
  assert.ok(
    scaledProduct > BigInt(MAX_SAFE),
    'the scaled product must exceed the safe integer range for this case to be meaningful',
  );

  const magnitudes = [
    MAX_SAFE,
    MAX_SAFE - 1,
    POWER_OF_TWO_52,
    POWER_OF_TWO_52 - 1,
    POWER_OF_TWO_52 + 1,
  ];
  for (const magnitude of magnitudes) {
    for (const cents of [magnitude, -magnitude]) {
      for (const basisPoints of [1, 3333, 5000, 9999, 10000]) {
        assertMatchesReference(cents, basisPoints);
      }
    }
  }
});

test('invalid input returns null', () => {
  const invalidCents = [
    NaN,
    Infinity,
    -Infinity,
    1.5,
    -0.5,
    '100',
    null,
    undefined,
    {},
    [],
    true,
    false,
    2 ** 53,
    -(2 ** 53),
    Number.MAX_VALUE,
    Number.MIN_VALUE,
  ];
  for (const cents of invalidCents) {
    assert.strictEqual(taxCents(cents, 5000), null, `cents ${String(cents)} must be rejected`);
  }

  const invalidRates = [
    -1,
    10001,
    1.5,
    -0.5,
    NaN,
    Infinity,
    -Infinity,
    '5000',
    null,
    undefined,
    {},
    [],
    true,
    false,
    2 ** 53,
  ];
  for (const basisPoints of invalidRates) {
    assert.strictEqual(
      taxCents(100, basisPoints),
      null,
      `rate ${String(basisPoints)} must be rejected`,
    );
  }

  assert.strictEqual(taxCents(), null);
  assert.strictEqual(taxCents(100), null);

  assert.equal(taxCents(100, 0), 0);
  assert.equal(taxCents(100, 10000), 100);
});

test('matches the exact BigInt reference across a signed sweep', () => {
  const rates = [0, 1, 2500, 3333, 4999, 5000, 5001, 7500, 9999, 10000];
  for (let cents = -60; cents <= 60; cents += 1) {
    for (const basisPoints of rates) {
      const actual = assertMatchesReference(cents, basisPoints);
      assert.equal(Object.is(actual, -0), false, 'a result is never negative zero');
    }
  }
});
