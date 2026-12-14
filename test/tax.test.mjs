import assert from 'node:assert/strict';
import test from 'node:test';
import { taxCents } from '../src/math.mjs';

const SCALE = 10000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const TWO_POW_52 = 2 ** 52;

// Independent BigInt reference, kept out of the production module. It compares
// the exact distances from the absolute scaled product to its adjacent
// multiples of 10000, takes the even quotient on ties, restores the sign of
// the input and normalizes every zero result to positive zero.
function referenceTaxCents(cents, basisPoints) {
  const product = BigInt(Math.abs(cents)) * BigInt(basisPoints);
  const lower = (product / SCALE) * SCALE;
  const upper = lower + SCALE;
  const toLower = product - lower;
  const toUpper = upper - product;

  let quotient;
  if (toLower < toUpper) {
    quotient = lower / SCALE;
  } else if (toUpper < toLower) {
    quotient = upper / SCALE;
  } else {
    const lowerQuotient = lower / SCALE;
    const upperQuotient = upper / SCALE;
    quotient = lowerQuotient % 2n === 0n ? lowerQuotient : upperQuotient;
  }

  const magnitude = Number(quotient);
  if (magnitude === 0) {
    return 0;
  }
  return cents < 0 ? -magnitude : magnitude;
}

function describe(value) {
  return Object.is(value, -0) ? '-0' : String(value);
}

function assertPositiveZero(value, label) {
  assert.ok(Object.is(value, 0), `${label}: expected +0, received ${describe(value)}`);
  assert.ok(!Object.is(value, -0), `${label}: must never be negative zero`);
}

function assertMatchesReference(cents, basisPoints) {
  const label = `taxCents(${describe(cents)}, ${basisPoints})`;
  const actual = taxCents(cents, basisPoints);
  const expected = referenceTaxCents(cents, basisPoints);

  assert.equal(typeof actual, 'number', `${label} must return a number`);
  assert.ok(Number.isSafeInteger(actual), `${label} must return a safe integer`);
  assert.ok(
    Object.is(actual, expected),
    `${label}: expected ${describe(expected)}, received ${describe(actual)}`
  );
  assert.ok(
    Math.abs(actual) <= Math.abs(cents),
    `${label}: rounded magnitude must never exceed the input magnitude`
  );
}

test('taxCents matches the documented half-tie examples at rate 5000', () => {
  assertPositiveZero(taxCents(1, 5000), 'taxCents(1, 5000)');
  assert.equal(taxCents(3, 5000), 2);
  assertPositiveZero(taxCents(-1, 5000), 'taxCents(-1, 5000)');
  assert.equal(taxCents(-3, 5000), -2);
});

test('taxCents resolves half ties in both directions for charges', () => {
  // cents * 5000 / 10000 lands exactly on .5, so the even quotient wins.
  assertPositiveZero(taxCents(1, 5000), 'taxCents(1, 5000)'); // 0.5 -> 0
  assert.equal(taxCents(3, 5000), 2); // 1.5 -> 2
  assert.equal(taxCents(5, 5000), 2); // 2.5 -> 2
  assert.equal(taxCents(7, 5000), 4); // 3.5 -> 4
  assert.equal(taxCents(9, 5000), 4); // 4.5 -> 4
  assert.equal(taxCents(11, 5000), 6); // 5.5 -> 6
  assert.equal(taxCents(13, 5000), 6); // 6.5 -> 6

  for (const cents of [1, 3, 5, 7, 9, 11, 13]) {
    assertMatchesReference(cents, 5000);
  }
});

test('taxCents resolves half ties in both directions for refunds', () => {
  assertPositiveZero(taxCents(-1, 5000), 'taxCents(-1, 5000)'); // -0.5 -> +0
  assert.equal(taxCents(-3, 5000), -2); // -1.5 -> -2
  assert.equal(taxCents(-5, 5000), -2); // -2.5 -> -2
  assert.equal(taxCents(-7, 5000), -4); // -3.5 -> -4
  assert.equal(taxCents(-9, 5000), -4); // -4.5 -> -4
  assert.equal(taxCents(-11, 5000), -6); // -5.5 -> -6
  assert.equal(taxCents(-13, 5000), -6); // -6.5 -> -6

  for (const cents of [-1, -3, -5, -7, -9, -11, -13]) {
    assertMatchesReference(cents, 5000);
  }
});

test('taxCents handles tiny refunds', () => {
  for (const basisPoints of [0, 1, 1250, 2500, 4999, 5000]) {
    assertPositiveZero(taxCents(-1, basisPoints), `taxCents(-1, ${basisPoints})`);
    assertMatchesReference(-1, basisPoints);
  }

  assert.equal(taxCents(-1, 9999), -1); // 0.9999 -> 1 cent
  assert.equal(taxCents(-1, 10000), -1);
  assert.equal(taxCents(-2, 5000), -1); // exact
  assertPositiveZero(taxCents(-2, 2500), 'taxCents(-2, 2500)'); // -0.5 -> even 0
  assert.equal(taxCents(-3, 3333), -1); // 0.9999 -> 1 cent
  assert.equal(taxCents(-4, 2500), -1); // exact
  assertPositiveZero(taxCents(-4, 1250), 'taxCents(-4, 1250)'); // -0.5 -> even 0

  for (const cents of [-1, -2, -3, -4, -5]) {
    for (const basisPoints of [1, 1250, 2500, 3333, 4999, 5000, 9999, 10000]) {
      assertMatchesReference(cents, basisPoints);
    }
  }
});

test('taxCents normalizes a negative zero input to positive zero', () => {
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    assertPositiveZero(taxCents(-0, basisPoints), `taxCents(-0, ${basisPoints})`);
    assertMatchesReference(-0, basisPoints);
  }
  assert.ok(!Object.is(taxCents(-0, 10000), -0), 'negative zero must not leak into the result');
});

test('taxCents returns positive zero for a zero rate', () => {
  for (const cents of [0, 1, -1, 12345, -12345, MAX_SAFE, -MAX_SAFE, TWO_POW_52, -TWO_POW_52]) {
    assertPositiveZero(taxCents(cents, 0), `taxCents(${describe(cents)}, 0)`);
    assertMatchesReference(cents, 0);
  }
});

test('taxCents accepts the inclusive rate bounds', () => {
  assert.equal(taxCents(12345, 10000), 12345);
  assert.equal(taxCents(-12345, 10000), -12345);
  assertPositiveZero(taxCents(12345, 0), 'taxCents(12345, 0)');
  assertPositiveZero(taxCents(-12345, 0), 'taxCents(-12345, 0)');
});

test('taxCents stays exact for the largest safe integer at rates 9999 and 10000', () => {
  for (const basisPoints of [9999, 10000]) {
    for (const cents of [MAX_SAFE, -MAX_SAFE]) {
      assertMatchesReference(cents, basisPoints);
    }
  }

  // A rate of 10000 basis points is the exact identity.
  assert.equal(taxCents(MAX_SAFE, 10000), MAX_SAFE);
  assert.equal(taxCents(-MAX_SAFE, 10000), -MAX_SAFE);
});

test('taxCents stays exact for 2 ** 52 at rates 9999 and 10000', () => {
  for (const basisPoints of [9999, 10000]) {
    for (const cents of [TWO_POW_52, -TWO_POW_52]) {
      assertMatchesReference(cents, basisPoints);
    }
  }

  assert.equal(taxCents(TWO_POW_52, 10000), TWO_POW_52);
  assert.equal(taxCents(-TWO_POW_52, 10000), -TWO_POW_52);
});

test('taxCents does not rely on floating point rounding of the product', () => {
  const floatProduct = MAX_SAFE * 9999;
  assert.ok(
    !Number.isSafeInteger(floatProduct),
    'the intermediate product leaves the safe integer range, so float math is not exact'
  );
  assert.ok(
    BigInt(MAX_SAFE) * 9999n > BigInt(MAX_SAFE),
    'the exact product is larger than the input magnitude'
  );

  assertMatchesReference(MAX_SAFE, 9999);
  assertMatchesReference(-MAX_SAFE, 9999);
  assertMatchesReference(TWO_POW_52 + 1, 5000);
  assertMatchesReference(-(TWO_POW_52 + 1), 5000);
});

test('taxCents matches the BigInt reference across a grid of small values', () => {
  const rates = [0, 1, 2, 1250, 2500, 3333, 4999, 5000, 5001, 7500, 9998, 9999, 10000];
  for (let cents = -25; cents <= 25; cents += 1) {
    for (const basisPoints of rates) {
      assertMatchesReference(cents, basisPoints);
    }
  }
});

test('taxCents matches the BigInt reference for large magnitudes', () => {
  const magnitudes = [
    MAX_SAFE,
    MAX_SAFE - 1,
    MAX_SAFE - 2,
    TWO_POW_52,
    TWO_POW_52 + 1,
    TWO_POW_52 - 1,
    2 ** 51 + 1,
    2 ** 40 + 3
  ];
  const rates = [1, 5000, 9998, 9999, 10000];

  for (const magnitude of magnitudes) {
    for (const basisPoints of rates) {
      assertMatchesReference(magnitude, basisPoints);
      assertMatchesReference(-magnitude, basisPoints);
    }
  }
});

test('taxCents rejects everything that is not a safe integer in range', () => {
  const invalidCents = [
    1.5,
    -1.5,
    0.1,
    NaN,
    Infinity,
    -Infinity,
    '100',
    null,
    undefined,
    true,
    {},
    [],
    100n,
    2 ** 53,
    -(2 ** 53),
    MAX_SAFE + 2,
    -MAX_SAFE - 2
  ];
  for (const cents of invalidCents) {
    assert.equal(taxCents(cents, 5000), null, `taxCents(${describe(cents)}, 5000) must be null`);
  }

  const invalidRates = [
    -1,
    -10000,
    10001,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    '5000',
    null,
    undefined,
    true,
    5000n
  ];
  for (const basisPoints of invalidRates) {
    assert.equal(taxCents(100, basisPoints), null, `taxCents(100, ${describe(basisPoints)}) must be null`);
  }

  assert.equal(taxCents(), null);
  assert.equal(taxCents(100), null);
});
