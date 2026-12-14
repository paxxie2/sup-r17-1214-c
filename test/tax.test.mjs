import assert from 'node:assert/strict';
import test from 'node:test';
import { taxCents as taxFromBilling } from '../src/billing.mjs';
import { add, taxCents as taxFromMath } from '../src/math.mjs';

const SCALE = 10000n;

// Independent exact reference used to derive expectations at test time.
// It imports nothing from src and never applies floating point to the
// product: it compares the exact distances of the absolute scaled product to
// the two adjacent multiples of 10000n, takes the even quotient on an exact
// tie, then restores the sign and normalises zero to positive zero.
function referenceTaxCents(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return null;
  }
  if (basisPoints < 0 || basisPoints > 10000) {
    return null;
  }

  const amount = BigInt(cents);
  const rate = BigInt(basisPoints);
  const absolute = (amount < 0n ? -amount : amount) * rate;

  const lower = (absolute / SCALE) * SCALE;
  const upper = lower + SCALE;
  const distanceToLower = absolute - lower;
  const distanceToUpper = upper - absolute;

  let magnitude;
  if (distanceToLower < distanceToUpper) {
    magnitude = lower / SCALE;
  } else if (distanceToUpper < distanceToLower) {
    magnitude = upper / SCALE;
  } else {
    const lowerQuotient = lower / SCALE;
    const upperQuotient = upper / SCALE;
    magnitude = lowerQuotient % 2n === 0n ? lowerQuotient : upperQuotient;
  }

  if (magnitude === 0n) {
    return 0;
  }
  return amount < 0n ? -Number(magnitude) : Number(magnitude);
}

function describe(value) {
  return Object.is(value, -0) ? '-0' : String(value);
}

function assertTax(cents, basisPoints, expected) {
  const viaMath = taxFromMath(cents, basisPoints);
  const viaBilling = taxFromBilling(cents, basisPoints);
  assert.ok(
    Object.is(viaMath, expected),
    `math.taxCents(${describe(cents)}, ${describe(basisPoints)}) was ${describe(viaMath)}, expected ${describe(expected)}`,
  );
  assert.ok(
    Object.is(viaBilling, expected),
    `billing.taxCents(${describe(cents)}, ${describe(basisPoints)}) was ${describe(viaBilling)}, expected ${describe(expected)}`,
  );
}

test('math re-exports the same taxCents binding and keeps add', () => {
  assert.equal(typeof taxFromMath, 'function');
  assert.equal(typeof taxFromBilling, 'function');
  assert.strictEqual(taxFromMath, taxFromBilling);
  assert.equal(add(2, 3), 5);
  assert.equal(add(-3, 2), -1);
});

test('exact half ties round to the even integer in both directions', () => {
  const ties = [
    [1, 5000, 0],
    [3, 5000, 2],
    [5, 5000, 2],
    [7, 5000, 4],
    [-1, 5000, 0],
    [-3, 5000, -2],
    [-5, 5000, -2],
    [-7, 5000, -4],
    [2, 2500, 0],
    [6, 2500, 2],
    [-2, 2500, 0],
    [-6, 2500, -2],
  ];
  for (const [cents, rate, expected] of ties) {
    assertTax(cents, rate, expected);
    assert.ok(
      Object.is(referenceTaxCents(cents, rate), expected),
      `reference disagrees for ${cents} at ${rate}`,
    );
  }
});

test('tiny refunds collapse to positive zero', () => {
  for (const cents of [-1, -2, -3, -4999]) {
    assertTax(cents, 1, 0);
  }
  assertTax(-1, 4999, 0);
  assertTax(-1, 0, 0);
  assertTax(1, 1, 0);
  assertTax(-1, 10000, -1);
});

test('negative zero input is valid and returns positive zero', () => {
  for (const rate of [0, 1, 5000, 9999, 10000]) {
    const viaMath = taxFromMath(-0, rate);
    const viaBilling = taxFromBilling(-0, rate);
    assert.ok(Object.is(viaMath, 0), `math.taxCents(-0, ${rate}) was ${describe(viaMath)}`);
    assert.ok(Object.is(viaBilling, 0), `billing.taxCents(-0, ${rate}) was ${describe(viaBilling)}`);
    assert.ok(!Object.is(viaMath, -0));
    assert.ok(Object.is(referenceTaxCents(-0, rate), 0));
  }
});

test('a zero rate yields positive zero for both signs', () => {
  const amounts = [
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
  for (const cents of amounts) {
    assertTax(cents, 0, 0);
  }
});

test('rate 10000 reproduces the amount and normalises zero', () => {
  const amounts = [
    0,
    -0,
    1,
    -1,
    123456,
    -123456,
    2 ** 52,
    -(2 ** 52),
    Number.MAX_SAFE_INTEGER,
    -Number.MAX_SAFE_INTEGER,
  ];
  for (const cents of amounts) {
    const expected = referenceTaxCents(cents, 10000);
    assertTax(cents, 10000, expected);
    if (cents === 0) {
      assert.ok(Object.is(expected, 0));
    } else {
      assert.equal(expected, cents);
    }
  }
});

test('large safe-integer boundaries match the exact BigInt reference', () => {
  const amounts = [
    Number.MAX_SAFE_INTEGER,
    -Number.MAX_SAFE_INTEGER,
    2 ** 52,
    -(2 ** 52),
  ];
  for (const rate of [9999, 10000]) {
    for (const cents of amounts) {
      const expected = referenceTaxCents(cents, rate);
      assert.ok(Number.isSafeInteger(expected));
      assert.ok(Math.abs(expected) <= Math.abs(cents));
      assertTax(cents, rate, expected);
    }
  }
});

test('the reference reproduces the documented 9999 basis-point example', () => {
  assert.equal(referenceTaxCents(Number.MAX_SAFE_INTEGER, 9999), 9006298534815517);
  assert.equal(referenceTaxCents(-Number.MAX_SAFE_INTEGER, 9999), -9006298534815517);
});

test('invalid input returns null', () => {
  const invalidNumbers = [
    1.5,
    -0.5,
    NaN,
    Infinity,
    -Infinity,
    2 ** 53,
    -(2 ** 53),
    Number.MAX_SAFE_INTEGER + 2,
    -Number.MAX_SAFE_INTEGER - 2,
  ];
  const invalidValues = [
    ...invalidNumbers,
    '1',
    '5000',
    null,
    undefined,
    true,
    false,
    {},
    [],
    1n,
    5000n,
  ];
  for (const value of invalidValues) {
    assert.strictEqual(taxFromMath(value, 5000), null, `math cents ${describe(value)}`);
    assert.strictEqual(taxFromBilling(value, 5000), null, `billing cents ${describe(value)}`);
    assert.strictEqual(referenceTaxCents(value, 5000), null);
    assert.strictEqual(taxFromMath(1, value), null, `math rate ${describe(value)}`);
    assert.strictEqual(taxFromBilling(1, value), null, `billing rate ${describe(value)}`);
    assert.strictEqual(referenceTaxCents(1, value), null);
  }
  for (const rate of [-1, -10000, 10001, 10000.5]) {
    assert.strictEqual(taxFromMath(100, rate), null);
    assert.strictEqual(taxFromBilling(100, rate), null);
    assert.strictEqual(referenceTaxCents(100, rate), null);
  }
  assert.strictEqual(taxFromMath(), null);
  assert.strictEqual(taxFromBilling(1), null);
});

test('a sweep of small amounts and rates matches the reference', () => {
  const rates = [0, 1, 3, 2500, 4999, 5000, 5001, 9999, 10000];
  for (let cents = -30; cents <= 30; cents += 1) {
    for (const rate of rates) {
      assertTax(cents, rate, referenceTaxCents(cents, rate));
    }
  }
});

test('results are safe integers and never negative zero', () => {
  const cases = [
    [Number.MAX_SAFE_INTEGER, 9999],
    [-Number.MAX_SAFE_INTEGER, 9999],
    [2 ** 52, 9999],
    [-(2 ** 52), 9999],
    [Number.MAX_SAFE_INTEGER, 10000],
    [-Number.MAX_SAFE_INTEGER, 10000],
    [-0, 5000],
    [0, 5000],
    [-1, 1],
    [-1, 5000],
  ];
  for (const [cents, rate] of cases) {
    const result = taxFromMath(cents, rate);
    assert.ok(Number.isSafeInteger(result));
    assert.ok(!Object.is(result, -0));
    assert.ok(Object.is(result, taxFromBilling(cents, rate)));
  }
});
