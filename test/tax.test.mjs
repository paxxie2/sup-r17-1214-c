import assert from 'node:assert/strict';
import test from 'node:test';

import { add, taxCents } from '../src/math.mjs';
import { taxCents as billingTaxCents } from '../src/billing.mjs';

const DENOMINATOR = 10000n;
const HALF = DENOMINATOR / 2n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const TWO_POW_52 = 2 ** 52;

function describe(value) {
  if (Object.is(value, -0)) return '-0';
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'object' && value !== null) {
    return Object.prototype.toString.call(value);
  }
  return String(value);
}

// Independent exact reference used to derive expectations. It never calls the
// production code: the absolute scaled product is compared with its two
// adjacent multiples of 10000 using exact BigInt distances, an exact tie keeps
// the even quotient, and only then is the sign restored and zero normalised.
function referenceTaxCents(cents, basisPoints) {
  const scaled = BigInt(cents) * BigInt(basisPoints);
  const negative = scaled < 0n;
  const magnitude = negative ? -scaled : scaled;

  const lowerMultiple = (magnitude / DENOMINATOR) * DENOMINATOR;
  const upperMultiple = lowerMultiple + DENOMINATOR;
  const distanceToLower = magnitude - lowerMultiple;
  const distanceToUpper = upperMultiple - magnitude;

  let chosenMultiple;
  if (distanceToLower < distanceToUpper) {
    chosenMultiple = lowerMultiple;
  } else if (distanceToUpper < distanceToLower) {
    chosenMultiple = upperMultiple;
  } else {
    const lowerQuotient = lowerMultiple / DENOMINATOR;
    chosenMultiple = lowerQuotient % 2n === 0n ? lowerMultiple : upperMultiple;
  }

  const quotient = chosenMultiple / DENOMINATOR;
  if (quotient === 0n) return 0;
  const value = Number(quotient);
  return negative ? -value : value;
}

// Test-side classification of a case, derived from exact BigInt arithmetic.
function tieDirection(cents, basisPoints) {
  const scaled = BigInt(cents) * BigInt(basisPoints);
  const magnitude = scaled < 0n ? -scaled : scaled;
  if (magnitude % DENOMINATOR !== HALF) return 'none';
  const lowerQuotient = magnitude / DENOMINATOR;
  return lowerQuotient % 2n === 0n ? 'down' : 'up';
}

function assertMatchesReference(cents, basisPoints) {
  const expected = referenceTaxCents(cents, basisPoints);
  const actual = taxCents(cents, basisPoints);
  const label = `taxCents(${describe(cents)}, ${describe(basisPoints)})`;

  assert.equal(typeof actual, 'number', `${label} must return a number`);
  assert.ok(
    Number.isSafeInteger(actual),
    `${label} must return a safe integer, received ${describe(actual)}`,
  );
  assert.ok(!Object.is(actual, -0), `${label} must never return negative zero`);
  assert.ok(
    Object.is(actual, expected),
    `${label} expected ${describe(expected)} but received ${describe(actual)}`,
  );

  return actual;
}

test('src/math.mjs re-exports the same taxCents function as src/billing.mjs', () => {
  assert.equal(typeof taxCents, 'function');
  assert.equal(typeof billingTaxCents, 'function');
  assert.strictEqual(taxCents, billingTaxCents);
});

test('src/math.mjs keeps the existing add export', () => {
  assert.equal(typeof add, 'function');
  assert.equal(add(-3, 2), -1);
});

test('documented tie examples at 5000 basis points', () => {
  assert.ok(Object.is(taxCents(1, 5000), 0), '1 cent at 5000 bp must yield +0');
  assert.equal(taxCents(3, 5000), 2);
  assert.ok(Object.is(taxCents(-1, 5000), 0), '-1 cent at 5000 bp must yield +0');
  assert.equal(taxCents(-3, 5000), -2);
});

test('half ties round to the even integer for charges and refunds', () => {
  const cases = [
    // [cents, basisPoints, expected]
    [1, 5000, 0],
    [3, 5000, 2],
    [5, 5000, 2],
    [7, 5000, 4],
    [9, 5000, 4],
    [11, 5000, 6],
    [-1, 5000, 0],
    [-3, 5000, -2],
    [-5, 5000, -2],
    [-7, 5000, -4],
    [-9, 5000, -4],
    [-11, 5000, -6],
    [2, 5000, 1],
    [-2, 5000, -1],
    [0, 5000, 0],
    [2, 2500, 0],
    [6, 2500, 2],
    [-2, 2500, 0],
    [-6, 2500, -2],
    [2, 7500, 2],
    [6, 7500, 4],
    [-2, 7500, -2],
    [-6, 7500, -4],
  ];

  for (const [cents, basisPoints, expected] of cases) {
    const actual = taxCents(cents, basisPoints);
    const label = `taxCents(${describe(cents)}, ${basisPoints})`;
    assert.ok(
      Object.is(actual, expected),
      `${label} expected ${describe(expected)} but received ${describe(actual)}`,
    );
    assertMatchesReference(cents, basisPoints);
  }
});

test('ties do not fall back to half-up or half-away-from-zero rounding', () => {
  assert.equal(taxCents(5, 5000), 2);
  assert.notEqual(taxCents(5, 5000), 3);
  assert.equal(taxCents(-5, 5000), -2);
  assert.notEqual(taxCents(-5, 5000), -3);
  assert.equal(taxCents(7, 5000), 4);
  assert.notEqual(taxCents(7, 5000), 3);
  assert.equal(taxCents(-7, 5000), -4);
  assert.notEqual(taxCents(-7, 5000), -3);
});

test('tiny refunds round symmetrically and never produce negative zero', () => {
  const cases = [
    [-1, 1, 0],
    [-1, 4999, 0],
    [-1, 5000, 0],
    [-1, 5001, -1],
    [-1, 9999, -1],
    [-1, 10000, -1],
    [-2, 2500, 0],
    [-3, 2500, -1],
    [-4, 2500, -1],
    [-5, 2500, -1],
    [-6, 2500, -2],
    [1, 1, 0],
    [1, 4999, 0],
    [1, 5000, 0],
    [1, 5001, 1],
    [3, 2500, 1],
    [6, 2500, 2],
  ];

  for (const [cents, basisPoints, expected] of cases) {
    const actual = taxCents(cents, basisPoints);
    const label = `taxCents(${describe(cents)}, ${basisPoints})`;
    assert.ok(
      Object.is(actual, expected),
      `${label} expected ${describe(expected)} but received ${describe(actual)}`,
    );
    assert.ok(!Object.is(actual, -0), `${label} must not be negative zero`);
    assertMatchesReference(cents, basisPoints);
  }
});

test('a zero rate always yields positive zero', () => {
  const centsValues = [
    0,
    -0,
    1,
    -1,
    7,
    -7,
    123456789,
    -123456789,
    MAX_SAFE,
    -MAX_SAFE,
    TWO_POW_52,
    -TWO_POW_52,
  ];

  for (const cents of centsValues) {
    const actual = taxCents(cents, 0);
    const label = `taxCents(${describe(cents)}, 0)`;
    assert.ok(
      Object.is(actual, 0),
      `${label} must be positive zero, received ${describe(actual)}`,
    );
    assert.ok(!Object.is(actual, -0), `${label} must not be negative zero`);
    assertMatchesReference(cents, 0);
  }
});

test('negative zero input is accepted and normalised to positive zero', () => {
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    const actual = taxCents(-0, basisPoints);
    const label = `taxCents(-0, ${basisPoints})`;
    assert.equal(typeof actual, 'number', `${label} must return a number`);
    assert.ok(
      Object.is(actual, 0),
      `${label} must be positive zero, received ${describe(actual)}`,
    );
    assert.ok(!Object.is(actual, -0), `${label} must not be negative zero`);
    assertMatchesReference(-0, basisPoints);
  }

  // Object.is is required here because -0 === 0 is true.
  assert.ok(Object.is(taxCents(-0, 5000), 0));
  assert.ok(!Object.is(taxCents(-0, 5000), -0));
  assert.ok(!Object.is(taxCents(-1, 5000), -0));
  assert.ok(!Object.is(taxCents(-1, 1), -0));
});

test('largest safe integers and 2**52 stay exact at 9999 and 10000', () => {
  const centsValues = [MAX_SAFE, -MAX_SAFE, TWO_POW_52, -TWO_POW_52];

  for (const cents of centsValues) {
    for (const basisPoints of [9999, 10000]) {
      const product = BigInt(cents) * BigInt(basisPoints);
      assert.ok(
        product > BigInt(MAX_SAFE) || product < -BigInt(MAX_SAFE),
        `taxCents(${describe(cents)}, ${basisPoints}) must exercise an intermediate product beyond the safe integer range`,
      );

      const actual = assertMatchesReference(cents, basisPoints);
      assert.ok(
        Math.abs(actual) <= Math.abs(cents),
        `taxCents(${describe(cents)}, ${basisPoints}) must not exceed the input magnitude`,
      );

      if (basisPoints === 10000) {
        assert.equal(
          actual,
          cents,
          `taxCents(${describe(cents)}, 10000) must return the input unchanged`,
        );
      }
    }
  }
});

test('large magnitudes resolve exact ties to the even integer', () => {
  const rates = [2500, 5000, 7500, 9999, 10000];
  const bases = [MAX_SAFE, TWO_POW_52];
  let ties = 0;

  for (const base of bases) {
    for (let offset = 0; offset <= 40; offset += 1) {
      const magnitude = base - offset;
      for (const cents of [magnitude, -magnitude]) {
        for (const basisPoints of rates) {
          assertMatchesReference(cents, basisPoints);
          if (tieDirection(cents, basisPoints) !== 'none') ties += 1;
        }
      }
    }
  }

  assert.ok(ties > 0, 'expected exact ties among the large cases');
});

test('small charges and refunds match the exact reference at every rate', () => {
  let tiesDown = 0;
  let tiesUp = 0;

  for (let magnitude = 1; magnitude <= 20; magnitude += 1) {
    for (const cents of [magnitude, -magnitude]) {
      for (let basisPoints = 0; basisPoints <= 10000; basisPoints += 1) {
        assertMatchesReference(cents, basisPoints);
        const direction = tieDirection(cents, basisPoints);
        if (direction === 'down') tiesDown += 1;
        else if (direction === 'up') tiesUp += 1;
      }
    }
  }

  assert.ok(tiesDown > 0, 'expected at least one tie rounded down to the even integer');
  assert.ok(tiesUp > 0, 'expected at least one tie rounded up to the even integer');
});

test('invalid inputs return null', () => {
  const invalidCents = [
    1.5,
    -0.5,
    NaN,
    Infinity,
    -Infinity,
    '100',
    '',
    null,
    undefined,
    true,
    false,
    {},
    [],
    [1],
    1n,
    MAX_SAFE + 1,
    -MAX_SAFE - 2,
    Number.MIN_SAFE_INTEGER - 1,
  ];

  for (const cents of invalidCents) {
    assert.equal(
      taxCents(cents, 5000),
      null,
      `taxCents(${describe(cents)}, 5000) must be null`,
    );
  }

  const invalidRates = [
    -1,
    -10000,
    10001,
    1000000000,
    0.5,
    NaN,
    Infinity,
    -Infinity,
    '5000',
    null,
    undefined,
    true,
    {},
    [],
    1n,
  ];

  for (const basisPoints of invalidRates) {
    assert.equal(
      taxCents(100, basisPoints),
      null,
      `taxCents(100, ${describe(basisPoints)}) must be null`,
    );
  }

  assert.equal(taxCents(), null, 'missing arguments must be null');
  assert.equal(taxCents(100), null, 'missing basisPoints must be null');
});
