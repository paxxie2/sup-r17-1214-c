import assert from 'node:assert/strict';
import test from 'node:test';
import { add, taxCents } from '../src/math.mjs';
import { taxCents as billingTaxCents } from '../src/billing.mjs';

const SCALE = 10000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const IMPLEMENTATIONS = [
  ['math.taxCents', taxCents],
  ['billing.taxCents', billingTaxCents],
];

// Independent exact reference used for every large expectation: it works only in
// BigInt, decides the rounding by comparing the exact distances from the scaled
// product to its two adjacent multiples of 10000, takes the even quotient on a
// tie, restores the sign afterwards and normalises every zero to +0.
function referenceTaxCents(cents, basisPoints) {
  const negative = cents < 0;
  const scaled = BigInt(Math.abs(cents)) * BigInt(basisPoints);
  const lower = (scaled / SCALE) * SCALE;
  const upper = lower + SCALE;
  const toLower = scaled - lower;
  const toUpper = upper - scaled;

  let quotient;
  if (toLower < toUpper) {
    quotient = lower / SCALE;
  } else if (toUpper < toLower) {
    quotient = upper / SCALE;
  } else {
    quotient = (lower / SCALE) % 2n === 0n ? lower / SCALE : upper / SCALE;
  }

  const signed = negative ? -quotient : quotient;
  return signed === 0n ? 0 : Number(signed);
}

function assertTax(cents, basisPoints, expected) {
  for (const [label, taxCentsFn] of IMPLEMENTATIONS) {
    const actual = taxCentsFn(cents, basisPoints);
    const where = `${label}(${cents}, ${basisPoints})`;
    if (expected === 0) {
      assert.ok(Object.is(actual, 0), `${where} should be +0, got ${actual}`);
    } else {
      assert.ok(Object.is(actual, expected), `${where} should be ${expected}, got ${actual}`);
    }
  }
}

function assertNull(cents, basisPoints) {
  for (const [label, taxCentsFn] of IMPLEMENTATIONS) {
    const actual = taxCentsFn(cents, basisPoints);
    assert.ok(actual === null, `${label}(${cents}, ${basisPoints}) should be null, got ${actual}`);
  }
}

test('math re-exports the very same taxCents function and keeps add', () => {
  assert.equal(typeof taxCents, 'function');
  assert.equal(typeof billingTaxCents, 'function');
  assert.ok(taxCents === billingTaxCents);
  assert.equal(add(-3, 2), -1);
  assert.equal(add(0, 7), 7);
});

test('reference agrees with the documented tie examples', () => {
  assert.ok(Object.is(referenceTaxCents(1, 5000), 0));
  assert.equal(referenceTaxCents(3, 5000), 2);
  assert.ok(Object.is(referenceTaxCents(-1, 5000), 0));
  assert.equal(referenceTaxCents(-3, 5000), -2);
});

test('half ties round to the even integer for charges and refunds', () => {
  const vectors = [
    [1, 5000, 0],
    [3, 5000, 2],
    [5, 5000, 2],
    [7, 5000, 4],
    [9, 5000, 4],
    [-1, 5000, 0],
    [-3, 5000, -2],
    [-5, 5000, -2],
    [-7, 5000, -4],
    [-9, 5000, -4],
  ];
  for (const [cents, basisPoints, expected] of vectors) {
    assertTax(cents, basisPoints, expected);
  }
});

test('non-tie fractions round to the nearest cent in both directions', () => {
  const vectors = [
    [2, 5000, 1],
    [4, 5000, 2],
    [-2, 5000, -1],
    [-4, 5000, -2],
    [1, 2500, 0],
    [3, 2500, 1],
    [-3, 2500, -1],
    [1, 7500, 1],
    [-1, 7500, -1],
    [3, 1666, 0],
    [3, 1667, 1],
    [-3, 1666, 0],
    [-3, 1667, -1],
  ];
  for (const [cents, basisPoints, expected] of vectors) {
    assertTax(cents, basisPoints, expected);
  }
});

test('tiny refunds keep their sign and collapse to positive zero', () => {
  const vectors = [
    [-1, 1, 0],
    [-1, 4999, 0],
    [-1, 5000, 0],
    [-2, 2500, 0],
    [-3, 1666, 0],
    [-5, 1, 0],
    [-1, 0, 0],
    [-3, 3333, -1],
    [-1, 7500, -1],
    [-1, 9999, -1],
    [-3, 1667, -1],
  ];
  for (const [cents, basisPoints, expected] of vectors) {
    assertTax(cents, basisPoints, expected);
  }
});

test('zero rate and zero cents always produce positive zero', () => {
  const centsValues = [0, -0, 1, -1, 3, -3, MAX_SAFE, -MAX_SAFE, 2 ** 52, -(2 ** 52)];
  for (const cents of centsValues) {
    assertTax(cents, 0, 0);
  }
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    assertTax(0, basisPoints, 0);
    assertTax(-0, basisPoints, 0);
  }
});

test('negative zero input is valid and returns positive zero', () => {
  for (const [label, taxCentsFn] of IMPLEMENTATIONS) {
    for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
      const actual = taxCentsFn(-0, basisPoints);
      assert.ok(Object.is(actual, 0), `${label}(-0, ${basisPoints}) should be +0`);
      assert.ok(!Object.is(actual, -0), `${label}(-0, ${basisPoints}) must not be -0`);
    }
  }
});

test('largest safe integers and 2**52 at rates 9999 and 10000 match the BigInt reference', () => {
  const centsValues = [MAX_SAFE, -MAX_SAFE, 2 ** 52, -(2 ** 52)];
  for (const cents of centsValues) {
    for (const basisPoints of [9999, 10000]) {
      const expected = referenceTaxCents(cents, basisPoints);
      assertTax(cents, basisPoints, expected);

      // The intermediate product really is beyond Number.MAX_SAFE_INTEGER here.
      const product = BigInt(Math.abs(cents)) * BigInt(basisPoints);
      assert.ok(product > BigInt(MAX_SAFE), 'vector must exercise products above the safe range');

      const actual = taxCents(cents, basisPoints);
      assert.ok(Number.isSafeInteger(actual), 'result must stay a safe integer');
      assert.ok(Math.abs(actual) <= Math.abs(cents), 'a rate at or below 100% cannot grow the amount');
      if (expected !== 0) {
        assert.equal(Math.sign(actual), Math.sign(cents));
      }
      if (basisPoints === 10000) {
        assert.ok(Object.is(actual, cents), 'a 100% rate must be the identity');
      }
    }
  }
});

test('invalid input returns null', () => {
  const invalidCases = [
    [0.5, 5000],
    [1.5, 0],
    [NaN, 5000],
    [Infinity, 5000],
    [-Infinity, 5000],
    ['100', 5000],
    [null, 5000],
    [undefined, 5000],
    [{}, 5000],
    [1n, 5000],
    [true, 5000],
    [MAX_SAFE + 1, 5000],
    [-(MAX_SAFE + 1), 5000],
    [2 ** 53, 5000],
    [-(2 ** 53), 5000],
    [100, -1],
    [100, 10001],
    [100, 1.5],
    [100, -0.5],
    [100, NaN],
    [100, Infinity],
    [100, '5000'],
    [100, null],
    [100, undefined],
    [100, MAX_SAFE],
    [100, 1n],
    [0.5, 0.5],
  ];
  for (const [cents, basisPoints] of invalidCases) {
    assertNull(cents, basisPoints);
  }
});

test('sweep of signed cents matches the independent reference', () => {
  const rates = [0, 1, 2, 3, 7, 333, 1666, 1667, 2500, 3333, 4999, 5000, 5001, 6250, 7500, 9999, 10000];
  for (let cents = -40; cents <= 40; cents += 1) {
    for (const basisPoints of rates) {
      assertTax(cents, basisPoints, referenceTaxCents(cents, basisPoints));
    }
  }
});

test('near-limit values match the independent reference across many rates', () => {
  const centsValues = [
    MAX_SAFE,
    MAX_SAFE - 1,
    -MAX_SAFE,
    -(MAX_SAFE - 1),
    2 ** 52,
    2 ** 52 + 1,
    -(2 ** 52),
    -(2 ** 52 + 1),
  ];
  const rates = [0, 1, 3333, 4999, 5000, 5001, 7500, 9999, 10000];
  for (const cents of centsValues) {
    for (const basisPoints of rates) {
      assertTax(cents, basisPoints, referenceTaxCents(cents, basisPoints));
    }
  }
});
