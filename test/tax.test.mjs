import assert from 'node:assert/strict';
import test from 'node:test';

import { add, taxCents } from '../src/math.mjs';
import { taxCents as billingTaxCents } from '../src/billing.mjs';

const SCALE = 10000n;

// Independent exact reference used only by the tests. It shares no code with
// the production implementation: the absolute scaled product is computed with
// BigInt, the exact distances to the two adjacent multiples of 10000 are
// compared, the even quotient wins an exact tie, the sign of the input is
// restored afterwards and every zero result is normalised to positive zero.
function referenceTaxCents(cents, basisPoints) {
  const scaled = BigInt(Math.abs(cents)) * BigInt(basisPoints);
  const lower = scaled / SCALE;
  const upper = lower + 1n;
  const lowerDistance = scaled - lower * SCALE;
  const upperDistance = upper * SCALE - scaled;

  let rounded;
  if (lowerDistance === upperDistance) {
    rounded = lower % 2n === 0n ? lower : upper;
  } else if (lowerDistance < upperDistance) {
    rounded = lower;
  } else {
    rounded = upper;
  }

  if (rounded === 0n) return 0;
  return cents < 0 ? -Number(rounded) : Number(rounded);
}

function assertPositiveZero(actual, message) {
  assert.ok(
    Object.is(actual, 0),
    `${message} -> expected +0, got ${Object.is(actual, -0) ? '-0' : String(actual)}`,
  );
}

test('reference matches the documented rate 5000 tie examples', () => {
  assert.equal(referenceTaxCents(1, 5000), 0);
  assert.equal(referenceTaxCents(3, 5000), 2);
  assert.equal(referenceTaxCents(-1, 5000), 0);
  assert.equal(referenceTaxCents(-3, 5000), -2);
  assertPositiveZero(referenceTaxCents(-1, 5000), 'reference(-1, 5000)');
});

test('documented rate 5000 tie examples hold through the public interface', () => {
  assertPositiveZero(taxCents(1, 5000), 'taxCents(1, 5000)');
  assert.equal(taxCents(3, 5000), 2);
  assertPositiveZero(taxCents(-1, 5000), 'taxCents(-1, 5000)');
  assert.equal(taxCents(-3, 5000), -2);
});

test('half ties round to even in both directions for charges and refunds', () => {
  // Rate 2500 makes magnitude * 2500 land exactly halfway whenever the
  // magnitude is 2 (mod 4); the literal expectations below are derived by hand
  // and cross-checked against the BigInt reference.
  const cases = [
    [2, 2500, 0],
    [6, 2500, 2],
    [10, 2500, 2],
    [14, 2500, 4],
    [-2, 2500, 0],
    [-6, 2500, -2],
    [-10, 2500, -2],
    [-14, 2500, -4],
  ];

  for (const [cents, rate, expected] of cases) {
    const actual = taxCents(cents, rate);
    assert.equal(actual, expected, `taxCents(${cents}, ${rate})`);
    assert.equal(referenceTaxCents(cents, rate), expected, `reference(${cents}, ${rate})`);
    if (expected === 0) assertPositiveZero(actual, `taxCents(${cents}, ${rate})`);
  }
});

test('non-tie remainders round toward and away from zero for both signs', () => {
  const cases = [
    [1, 2500, 0],
    [3, 2500, 1],
    [4, 2500, 1],
    [-1, 2500, 0],
    [-3, 2500, -1],
    [-4, 2500, -1],
    [1, 3333, 0],
    [2, 3333, 1],
    [-2, 3333, -1],
  ];

  for (const [cents, rate, expected] of cases) {
    const actual = taxCents(cents, rate);
    assert.equal(actual, expected, `taxCents(${cents}, ${rate})`);
    assert.equal(referenceTaxCents(cents, rate), expected, `reference(${cents}, ${rate})`);
    if (expected === 0) assertPositiveZero(actual, `taxCents(${cents}, ${rate})`);
  }
});

test('tiny refunds never produce negative zero and round exactly', () => {
  const cases = [
    [-1, 1, 0],
    [-1, 4999, 0],
    [-1, 5000, 0],
    [-1, 5001, -1],
    [-1, 9999, -1],
    [-1, 10000, -1],
    [-2, 2500, 0],
    [-3, 2500, -1],
  ];

  for (const [cents, rate, expected] of cases) {
    const actual = taxCents(cents, rate);
    assert.equal(actual, expected, `taxCents(${cents}, ${rate})`);
    assert.equal(referenceTaxCents(cents, rate), expected, `reference(${cents}, ${rate})`);
    assert.ok(!Object.is(actual, -0), `taxCents(${cents}, ${rate}) must not be -0`);
  }
});

test('a zero rate always yields positive zero', () => {
  const centsValues = [
    0,
    -0,
    1,
    -1,
    12345,
    -12345,
    2 ** 52,
    -(2 ** 52),
    Number.MAX_SAFE_INTEGER,
    -Number.MAX_SAFE_INTEGER,
  ];

  for (const cents of centsValues) {
    const actual = taxCents(cents, 0);
    assert.equal(actual, 0, `taxCents(${cents}, 0)`);
    assertPositiveZero(actual, `taxCents(${cents}, 0)`);
  }
});

test('negative zero input is valid and normalises to positive zero', () => {
  for (const rate of [0, 1, 5000, 9999, 10000]) {
    const actual = taxCents(-0, rate);
    assert.equal(actual, 0, `taxCents(-0, ${rate})`);
    assert.ok(Object.is(actual, 0), `taxCents(-0, ${rate}) must be +0`);
    assert.ok(!Object.is(actual, -0), `taxCents(-0, ${rate}) must not be -0`);
  }
});

test('largest safe integers and 2**52 round exactly at rates 9999 and 10000', () => {
  const centsValues = [
    Number.MAX_SAFE_INTEGER,
    -Number.MAX_SAFE_INTEGER,
    2 ** 52,
    -(2 ** 52),
  ];

  for (const cents of centsValues) {
    for (const rate of [9999, 10000]) {
      const expected = referenceTaxCents(cents, rate);
      const actual = taxCents(cents, rate);
      assert.equal(actual, expected, `taxCents(${cents}, ${rate})`);
      assert.equal(typeof actual, 'number', `taxCents(${cents}, ${rate}) must be a number`);
      assert.ok(Number.isSafeInteger(actual), `taxCents(${cents}, ${rate}) must stay a safe integer`);
      assert.ok(Math.abs(actual) <= Math.abs(cents), `taxCents(${cents}, ${rate}) must not exceed the input magnitude`);
    }
    // A full rate is the identity, which pins the sign handling at the boundary.
    assert.equal(taxCents(cents, 10000), cents, `taxCents(${cents}, 10000)`);
  }
});

test('sweep over signed amounts and rates matches the exact BigInt reference', () => {
  const centsValues = [
    -9007199254740991,
    -4503599627370496,
    -123456789,
    -10001,
    -9999,
    -14,
    -3,
    -2,
    -1,
    -0,
    0,
    1,
    2,
    3,
    14,
    9999,
    10001,
    123456789,
    4503599627370496,
    9007199254740991,
  ];
  const rates = [0, 1, 2500, 3333, 4999, 5000, 5001, 7500, 9999, 10000];

  for (const cents of centsValues) {
    for (const rate of rates) {
      const expected = referenceTaxCents(cents, rate);
      const actual = taxCents(cents, rate);
      const label = `taxCents(${Object.is(cents, -0) ? '-0' : cents}, ${rate})`;

      assert.equal(actual, expected, label);
      assert.equal(typeof actual, 'number', `${label} must be a number`);
      assert.ok(Number.isSafeInteger(actual), `${label} must stay a safe integer`);
      assert.ok(!Object.is(actual, -0), `${label} must not be -0`);
      if (expected === 0) assertPositiveZero(actual, label);
    }
  }
});

test('invalid inputs return null', () => {
  const invalidCents = [
    NaN,
    Infinity,
    -Infinity,
    1.5,
    -0.5,
    '100',
    null,
    undefined,
    true,
    {},
    [],
    10n,
    2 ** 53,
    -(2 ** 53),
    Number.MAX_SAFE_INTEGER + 1,
    -Number.MAX_SAFE_INTEGER - 1,
  ];
  const invalidRates = [
    -1,
    10001,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    '5000',
    null,
    undefined,
    true,
    {},
    [],
    5000n,
    2 ** 53,
  ];

  for (const cents of invalidCents) {
    assert.equal(taxCents(cents, 5000), null, `cents ${String(cents)}`);
  }
  for (const rate of invalidRates) {
    assert.equal(taxCents(12345, rate), null, `rate ${String(rate)}`);
  }

  assert.equal(taxCents(), null);
  assert.equal(taxCents(100), null);
});

test('math.mjs re-exports the identical billing taxCents and keeps add', () => {
  assert.equal(typeof taxCents, 'function');
  assert.equal(typeof billingTaxCents, 'function');
  assert.equal(taxCents, billingTaxCents);
  assert.equal(add(1, 2), 3);
  assert.equal(add(-3, 2), -1);
  assert.equal(add(0, 7), 7);
});
