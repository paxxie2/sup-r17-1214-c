import assert from 'node:assert/strict';
import test from 'node:test';

import { taxCents as billingTaxCents } from '../src/billing.mjs';
import { taxCents } from '../src/math.mjs';

const SCALE = 10000n;
const HALF = 5000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

/**
 * Independent exact reference, deliberately re-derived here so that it shares
 * no code with the production implementation.
 *
 * It scales with BigInt only, compares the exact distances of the absolute
 * scaled product to its two adjacent multiples of 10000, takes the even
 * quotient on a tie, restores the sign and normalises every zero result to
 * positive zero.
 */
function referenceTaxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return null;
  }
  if (basisPoints < 0 || basisPoints > 10000) {
    return null;
  }

  const product = BigInt(cents) * BigInt(basisPoints);
  const negative = product < 0n;
  const magnitude = negative ? -product : product;
  const quotient = magnitude / SCALE;
  const remainder = magnitude % SCALE;
  const distanceDown = remainder;
  const distanceUp = SCALE - remainder;

  let rounded = quotient;
  if (distanceUp < distanceDown) {
    rounded = quotient + 1n;
  } else if (distanceUp === distanceDown && quotient % 2n === 1n) {
    rounded = quotient + 1n;
  }

  const signed = negative ? -rounded : rounded;
  return signed === 0n ? 0 : Number(signed);
}

function describe(value) {
  if (Object.is(value, -0)) {
    return '-0';
  }
  return typeof value === 'number' ? String(value) : `${typeof value} ${String(value)}`;
}

/** Exact comparison that distinguishes +0 from -0. */
function expectSame(actual, expected, label) {
  if (typeof actual === 'number' && Object.is(actual, expected)) {
    return;
  }
  assert.fail(`${label}: expected ${describe(expected)}, got ${describe(actual)}`);
}

// Small expectations below are derived by hand from the rounding rule; large
// expectations are never transcribed and always come from referenceTaxCents.
const chargeTies = [
  { cents: 1, basisPoints: 5000, expected: 0 },
  { cents: 3, basisPoints: 5000, expected: 2 },
  { cents: 5, basisPoints: 5000, expected: 2 },
  { cents: 7, basisPoints: 5000, expected: 4 },
  { cents: 9, basisPoints: 5000, expected: 4 },
  { cents: 11, basisPoints: 5000, expected: 6 },
  { cents: 2, basisPoints: 2500, expected: 0 },
  { cents: 6, basisPoints: 2500, expected: 2 },
  { cents: 10, basisPoints: 2500, expected: 2 },
  { cents: 14, basisPoints: 2500, expected: 4 },
  { cents: 2, basisPoints: 7500, expected: 2 },
  { cents: 6, basisPoints: 7500, expected: 4 },
  { cents: 10, basisPoints: 7500, expected: 8 },
];

const nearestCases = [
  { cents: 2, basisPoints: 5000, expected: 1 },
  { cents: 4, basisPoints: 5000, expected: 2 },
  { cents: 6, basisPoints: 5000, expected: 3 },
  { cents: 1, basisPoints: 3333, expected: 0 },
  { cents: 2, basisPoints: 3333, expected: 1 },
  { cents: 3, basisPoints: 3333, expected: 1 },
  { cents: 4999, basisPoints: 1, expected: 0 },
  { cents: 5001, basisPoints: 1, expected: 1 },
  { cents: 1, basisPoints: 10000, expected: 1 },
];

const tinyRefunds = [
  { cents: -1, basisPoints: 1, expected: 0 },
  { cents: -1, basisPoints: 2500, expected: 0 },
  { cents: -1, basisPoints: 5000, expected: 0 },
  { cents: -1, basisPoints: 9999, expected: -1 },
  { cents: -1, basisPoints: 10000, expected: -1 },
  { cents: -2, basisPoints: 1, expected: 0 },
  { cents: -3, basisPoints: 1, expected: 0 },
  { cents: -4, basisPoints: 1, expected: 0 },
  { cents: -3, basisPoints: 5000, expected: -2 },
  { cents: -4999, basisPoints: 1, expected: 0 },
  { cents: -5001, basisPoints: 1, expected: -1 },
  { cents: -9999, basisPoints: 1, expected: -1 },
];

test('rate 5000 tie examples from the specification', () => {
  expectSame(taxCents(1, 5000), 0, 'taxCents(1, 5000)');
  expectSame(taxCents(3, 5000), 2, 'taxCents(3, 5000)');
  expectSame(taxCents(-1, 5000), 0, 'taxCents(-1, 5000)');
  expectSame(taxCents(-3, 5000), -2, 'taxCents(-3, 5000)');
});

test('half ties resolve to the even integer in both directions for charges', () => {
  for (const { cents, basisPoints, expected } of chargeTies) {
    const actual = taxCents(cents, basisPoints);
    expectSame(actual, expected, `taxCents(${cents}, ${basisPoints})`);
    expectSame(actual, referenceTaxCents(cents, basisPoints), `reference for ${cents}@${basisPoints}`);
    assert.ok(!Object.is(actual, -0), `taxCents(${cents}, ${basisPoints}) returned -0`);
  }
});

test('half ties resolve to the even integer in both directions for refunds', () => {
  for (const { cents, basisPoints, expected } of chargeTies) {
    const refundCents = -cents;
    const refundExpected = expected === 0 ? 0 : -expected;
    const actual = taxCents(refundCents, basisPoints);
    expectSame(actual, refundExpected, `taxCents(${refundCents}, ${basisPoints})`);
    expectSame(actual, referenceTaxCents(refundCents, basisPoints), `reference for ${refundCents}@${basisPoints}`);
    assert.ok(!Object.is(actual, -0), `taxCents(${refundCents}, ${basisPoints}) returned -0`);
  }
});

test('non-tie values round to the nearest cent for charges and refunds', () => {
  for (const { cents, basisPoints, expected } of nearestCases) {
    expectSame(taxCents(cents, basisPoints), expected, `taxCents(${cents}, ${basisPoints})`);
    const refundExpected = expected === 0 ? 0 : -expected;
    expectSame(taxCents(-cents, basisPoints), refundExpected, `taxCents(${-cents}, ${basisPoints})`);
  }
});

test('tiny refunds collapse to positive zero or keep their sign', () => {
  for (const { cents, basisPoints, expected } of tinyRefunds) {
    const actual = taxCents(cents, basisPoints);
    expectSame(actual, expected, `taxCents(${cents}, ${basisPoints})`);
    expectSame(actual, referenceTaxCents(cents, basisPoints), `reference for ${cents}@${basisPoints}`);
    if (expected === 0) {
      assert.ok(Object.is(actual, 0), `taxCents(${cents}, ${basisPoints}) must be +0`);
      assert.ok(!Object.is(actual, -0), `taxCents(${cents}, ${basisPoints}) must not be -0`);
    } else {
      assert.ok(actual < 0, `taxCents(${cents}, ${basisPoints}) must stay negative`);
    }
  }
});

test('a zero rate yields positive zero for charges and refunds', () => {
  for (const cents of [0, 1, -1, 12345, -12345, MAX_SAFE, -MAX_SAFE]) {
    const actual = taxCents(cents, 0);
    assert.ok(Object.is(actual, 0), `taxCents(${cents}, 0) must be +0, got ${describe(actual)}`);
    assert.ok(!Object.is(actual, -0), `taxCents(${cents}, 0) must not be -0`);
  }
  assert.ok(Object.is(taxCents(5, -0), 0), 'a negative zero rate is the rate 0');
});

test('negative zero cents is valid and normalises to positive zero', () => {
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    const actual = taxCents(-0, basisPoints);
    assert.ok(Object.is(actual, 0), `taxCents(-0, ${basisPoints}) must be +0, got ${describe(actual)}`);
    assert.ok(!Object.is(actual, -0), `taxCents(-0, ${basisPoints}) must not be -0`);
    assert.equal(Object.is(actual, -0), false);
  }
});

test('invalid input returns null', () => {
  const invalidCents = [
    NaN,
    Infinity,
    -Infinity,
    1.5,
    -1.5,
    '1',
    '',
    null,
    undefined,
    true,
    {},
    [],
    () => 1,
    10n,
    2 ** 53,
    MAX_SAFE + 1,
    -(2 ** 53),
    Number.MIN_VALUE,
  ];
  const invalidRates = [
    NaN,
    Infinity,
    -Infinity,
    0.5,
    -1,
    10001,
    10000.5,
    '5000',
    null,
    undefined,
    true,
    {},
    [],
    10n,
    2 ** 53,
  ];

  for (const cents of invalidCents) {
    const actual = taxCents(cents, 5000);
    assert.equal(actual, null, `taxCents(${describe(cents)}, 5000) must be null`);
    assert.equal(referenceTaxCents(cents, 5000), null, 'reference guard for cents');
  }

  for (const basisPoints of invalidRates) {
    const actual = taxCents(100, basisPoints);
    assert.equal(actual, null, `taxCents(100, ${describe(basisPoints)}) must be null`);
    assert.equal(referenceTaxCents(100, basisPoints), null, 'reference guard for rates');
  }

  assert.equal(taxCents(), null, 'missing arguments must be null');
});

test('largest safe integers and 2**52 match the exact BigInt reference', () => {
  const magnitudes = [MAX_SAFE, 2 ** 52];
  const rates = [9999, 10000];

  for (const magnitude of magnitudes) {
    for (const cents of [magnitude, -magnitude]) {
      for (const basisPoints of rates) {
        const expected = referenceTaxCents(cents, basisPoints);
        const actual = taxCents(cents, basisPoints);
        expectSame(actual, expected, `taxCents(${cents}, ${basisPoints})`);
        assert.ok(Number.isSafeInteger(actual), `taxCents(${cents}, ${basisPoints}) must be a safe integer`);
        if (actual !== 0) {
          assert.equal(Math.sign(actual), Math.sign(cents), 'sign must follow the cents sign');
        }
      }
    }
  }

  // A rate of 10000 is the identity, which needs no transcribed constant.
  assert.equal(taxCents(MAX_SAFE, 10000), MAX_SAFE);
  assert.equal(taxCents(-MAX_SAFE, 10000), -MAX_SAFE);
  assert.equal(taxCents(2 ** 52, 10000), 2 ** 52);
  assert.equal(taxCents(-(2 ** 52), 10000), -(2 ** 52));

  // The scaled products really do leave the safe integer range, so the
  // implementation cannot rely on double precision for the intermediate step.
  assert.ok(BigInt(MAX_SAFE) * 10000n > BigInt(MAX_SAFE));
  assert.ok(BigInt(MAX_SAFE) * 9999n > BigInt(MAX_SAFE));
  assert.ok(BigInt(2 ** 52) * 10000n > BigInt(MAX_SAFE));
  assert.ok(BigInt(2 ** 52) * 9999n > BigInt(MAX_SAFE));
});

test('small charges and refunds match the exact reference at every rate', () => {
  for (let cents = -25; cents <= 25; cents += 1) {
    for (let basisPoints = 0; basisPoints <= 10000; basisPoints += 1) {
      const expected = referenceTaxCents(cents, basisPoints);
      const actual = taxCents(cents, basisPoints);
      if (typeof actual !== 'number' || !Object.is(actual, expected) || Object.is(actual, -0)) {
        assert.fail(
          `taxCents(${cents}, ${basisPoints}): expected ${describe(expected)}, got ${describe(actual)}`,
        );
      }
    }
  }
});

test('selected larger values match the exact reference', () => {
  const centsValues = [
    0,
    1,
    -1,
    9999,
    -9999,
    10000,
    -10000,
    10001,
    -10001,
    123456789,
    -123456789,
    2 ** 31,
    -(2 ** 31),
    2 ** 40,
    -(2 ** 40),
    MAX_SAFE,
    -MAX_SAFE,
    2 ** 52,
    -(2 ** 52),
  ];
  const rateValues = [0, 1, 2, 3333, 4999, 5000, 5001, 7500, 9999, 10000];

  for (const cents of centsValues) {
    for (const basisPoints of rateValues) {
      expectSame(
        taxCents(cents, basisPoints),
        referenceTaxCents(cents, basisPoints),
        `taxCents(${cents}, ${basisPoints})`,
      );
    }
  }
});

test('refunds mirror charges except that zero stays positive zero', () => {
  const centsValues = [1, 2, 3, 5, 7, 11, 9999, 10001, 123456789, MAX_SAFE, 2 ** 52];
  const rateValues = [1, 2500, 3333, 5000, 7500, 9999, 10000];

  for (const cents of centsValues) {
    for (const basisPoints of rateValues) {
      const charge = taxCents(cents, basisPoints);
      const refund = taxCents(-cents, basisPoints);
      if (charge === 0) {
        assert.ok(Object.is(refund, 0), `taxCents(${-cents}, ${basisPoints}) must be +0`);
      } else {
        assert.equal(refund, -charge, `refund of ${cents}@${basisPoints} must mirror the charge`);
      }
    }
  }
});

test('src/math.mjs re-exports the identical billing function', () => {
  assert.equal(typeof taxCents, 'function');
  assert.equal(typeof billingTaxCents, 'function');
  assert.ok(Object.is(taxCents, billingTaxCents), 'math and billing must export the same function object');
});
