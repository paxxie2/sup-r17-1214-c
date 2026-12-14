import assert from 'node:assert/strict';
import test from 'node:test';
import { add, taxCents as mathTaxCents } from '../src/math.mjs';
import { taxCents as billingTaxCents } from '../src/billing.mjs';

const SCALE = 10000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

// Independent exact reference, written from the specification only: scale with
// BigInt so the intermediate product stays exact, compare the exact distances
// of the absolute product to its two adjacent multiples of 10000n, take the
// even quotient on an exact tie, then restore the sign and normalise every
// zero result to positive zero.
function referenceTaxCents(cents, basisPoints) {
  const raw = BigInt(cents);
  const magnitude = raw < 0n ? -raw : raw;
  const product = magnitude * BigInt(basisPoints);

  const lowerQuotient = product / SCALE;
  const remainder = product - lowerQuotient * SCALE;
  const distanceToLower = remainder;
  const distanceToUpper = SCALE - remainder;

  let rounded;
  if (distanceToLower < distanceToUpper) {
    rounded = lowerQuotient;
  } else if (distanceToLower > distanceToUpper) {
    rounded = lowerQuotient + 1n;
  } else {
    rounded = lowerQuotient % 2n === 0n ? lowerQuotient : lowerQuotient + 1n;
  }

  if (rounded === 0n) {
    return 0;
  }

  const value = Number(rounded);
  return cents < 0 ? -value : value;
}

function describe(value) {
  return Object.is(value, -0) ? '-0' : String(value);
}

function assertPositiveZero(actual, label) {
  assert.equal(typeof actual, 'number', `${label}: expected a number`);
  assert.ok(Object.is(actual, 0), `${label}: expected +0, received ${describe(actual)}`);
  assert.ok(!Object.is(actual, -0), `${label}: expected +0, received -0`);
}

test('the math facade re-exports the billing taxCents and keeps add', () => {
  assert.equal(typeof mathTaxCents, 'function');
  assert.equal(typeof billingTaxCents, 'function');
  assert.equal(mathTaxCents, billingTaxCents);
  assert.equal(add(2, 3), 5);
});

test('half ties round to the even integer for charges and refunds', () => {
  const tieCases = [
    { rate: 5000, cents: 1, expected: 0 },
    { rate: 5000, cents: 3, expected: 2 },
    { rate: 5000, cents: 5, expected: 2 },
    { rate: 5000, cents: 7, expected: 4 },
    { rate: 5000, cents: 9, expected: 4 },
    { rate: 5000, cents: 11, expected: 6 },
    { rate: 5000, cents: -1, expected: 0 },
    { rate: 5000, cents: -3, expected: -2 },
    { rate: 5000, cents: -5, expected: -2 },
    { rate: 5000, cents: -7, expected: -4 },
    { rate: 5000, cents: -9, expected: -4 },
    { rate: 5000, cents: -11, expected: -6 },
    { rate: 2500, cents: 2, expected: 0 },
    { rate: 2500, cents: 6, expected: 2 },
    { rate: 2500, cents: 10, expected: 2 },
    { rate: 2500, cents: 14, expected: 4 },
    { rate: 2500, cents: -2, expected: 0 },
    { rate: 2500, cents: -6, expected: -2 },
    { rate: 2500, cents: -10, expected: -2 },
    { rate: 2500, cents: -14, expected: -4 }
  ];

  for (const { rate, cents, expected } of tieCases) {
    const label = `taxCents(${cents}, ${rate})`;
    const actual = mathTaxCents(cents, rate);

    assert.equal(actual, expected, label);
    assert.equal(actual, referenceTaxCents(cents, rate), `${label} vs BigInt reference`);
    assert.equal(billingTaxCents(cents, rate), actual, `${label} via the billing module`);

    if (expected === 0) {
      assertPositiveZero(actual, label);
    } else {
      assert.equal(typeof actual, 'number', `${label}: expected a number`);
      assert.ok(Number.isSafeInteger(actual), `${label}: expected a safe integer`);
      assert.ok(!Object.is(actual, -0), `${label}: unexpected negative zero`);
    }
  }
});

test('tiny refunds collapse to positive zero and never to negative zero', () => {
  const collapsing = [
    { cents: -1, rate: 1 },
    { cents: -1, rate: 2499 },
    { cents: -1, rate: 4999 },
    { cents: -1, rate: 5000 },
    { cents: -2, rate: 1 },
    { cents: -2, rate: 2499 },
    { cents: -3, rate: 1666 },
    { cents: -4, rate: 1249 }
  ];

  for (const { cents, rate } of collapsing) {
    const label = `taxCents(${cents}, ${rate})`;
    const actual = mathTaxCents(cents, rate);
    assertPositiveZero(actual, label);
    assert.equal(referenceTaxCents(cents, rate), 0, `${label}: reference must agree on zero`);
  }

  const surviving = [
    { cents: -1, rate: 5001 },
    { cents: -1, rate: 9999 },
    { cents: -1, rate: 10000 },
    { cents: -2, rate: 5000 }
  ];

  for (const { cents, rate } of surviving) {
    const label = `taxCents(${cents}, ${rate})`;
    const actual = mathTaxCents(cents, rate);
    const expected = referenceTaxCents(cents, rate);

    assert.equal(actual, expected, label);
    assert.ok(expected < 0, `${label}: a tiny refund must stay negative`);
    assert.ok(Object.is(actual, expected), `${label}: sign must match exactly`);
  }
});

test('a zero rate yields positive zero for charges and refunds', () => {
  const amounts = [0, -0, 1, -1, 7, -7, 12345, -12345, MAX_SAFE, -MAX_SAFE, 2 ** 52, -(2 ** 52)];

  for (const cents of amounts) {
    const label = `taxCents(${describe(cents)}, 0)`;
    const actual = mathTaxCents(cents, 0);

    assertPositiveZero(actual, label);
    assert.equal(referenceTaxCents(cents, 0), 0, `${label}: reference must agree on zero`);
    assert.equal(billingTaxCents(cents, 0), 0, `${label} via the billing module`);
  }
});

test('negative zero input is accepted and yields positive zero', () => {
  const input = -0;
  assert.ok(Object.is(input, -0), 'the fixture itself must be negative zero');

  for (const rate of [0, 1, 5000, 9999, 10000]) {
    const label = `taxCents(-0, ${rate})`;
    const actual = mathTaxCents(input, rate);

    assert.notEqual(actual, null, `${label}: negative zero is a valid safe integer`);
    assertPositiveZero(actual, label);
    assert.equal(referenceTaxCents(input, rate), 0, `${label}: reference must agree on zero`);
  }
});

test('largest safe integers round exactly at rates 9999 and 10000', () => {
  const magnitudes = [MAX_SAFE, 2 ** 52];
  const rates = [9999, 10000];

  // The scaled product of these magnitudes leaves the exact range of doubles,
  // so every expectation below comes from the BigInt reference at run time and
  // no large literal is transcribed.
  assert.ok(BigInt(MAX_SAFE) * SCALE > BigInt(MAX_SAFE), 'the scaled product exceeds the input');
  assert.ok(BigInt(MAX_SAFE) * SCALE > BigInt(2 ** 53), 'the scaled product exceeds 2**53');

  for (const magnitude of magnitudes) {
    for (const sign of [1, -1]) {
      const cents = sign * magnitude;

      for (const basisPoints of rates) {
        const label = `taxCents(${cents}, ${basisPoints})`;
        const expected = referenceTaxCents(cents, basisPoints);
        const actual = mathTaxCents(cents, basisPoints);

        assert.equal(typeof actual, 'number', `${label}: expected a number`);
        assert.ok(Number.isSafeInteger(actual), `${label}: expected a safe integer`);
        assert.equal(actual, expected, label);
        assert.ok(Object.is(actual, expected), `${label}: sign and zero must match exactly`);
        assert.equal(billingTaxCents(cents, basisPoints), expected, `${label} via the billing module`);

        if (basisPoints === 10000) {
          assert.equal(actual, cents, `${label}: a full rate returns the amount unchanged`);
        } else {
          assert.equal(Math.sign(actual), Math.sign(cents), `${label}: the sign must be preserved`);
          assert.ok(Math.abs(actual) < Math.abs(cents), `${label}: a reduced rate must shrink the amount`);
        }
      }
    }
  }
});

test('matches the exact BigInt reference across a sweep of amounts and rates', () => {
  const amounts = [];
  for (let cents = -30; cents <= 30; cents += 1) {
    amounts.push(cents);
  }
  amounts.push(123456789, -123456789, 2 ** 40, -(2 ** 40), MAX_SAFE - 1, -(MAX_SAFE - 1));

  const rates = [0, 1, 2, 3, 2500, 3333, 4999, 5000, 5001, 6666, 7500, 9999, 10000];

  for (const cents of amounts) {
    for (const basisPoints of rates) {
      const label = `taxCents(${cents}, ${basisPoints})`;
      const expected = referenceTaxCents(cents, basisPoints);
      const actual = mathTaxCents(cents, basisPoints);

      assert.equal(typeof actual, 'number', `${label}: expected a number`);
      assert.ok(Number.isSafeInteger(actual), `${label}: expected a safe integer`);
      assert.equal(actual, expected, label);
      assert.ok(Object.is(actual, expected), `${label}: zero sign must match exactly`);

      if (expected === 0) {
        assertPositiveZero(actual, label);
      }
    }
  }
});

test('invalid input returns null', () => {
  const invalidAmounts = [
    1.5,
    -0.5,
    NaN,
    Infinity,
    -Infinity,
    '100',
    null,
    undefined,
    {},
    [],
    true,
    1n,
    MAX_SAFE + 1,
    -MAX_SAFE - 1,
    2 ** 53,
    1e300
  ];

  for (const cents of invalidAmounts) {
    const label = `taxCents(${describe(cents)}, 5000)`;
    assert.equal(mathTaxCents(cents, 5000), null, label);
    assert.equal(billingTaxCents(cents, 5000), null, `${label} via the billing module`);
  }

  const invalidRates = [
    -1,
    10001,
    1.5,
    -0.5,
    10000.0001,
    NaN,
    Infinity,
    -Infinity,
    '5000',
    null,
    undefined,
    {},
    [],
    true,
    1n,
    2 ** 53
  ];

  for (const basisPoints of invalidRates) {
    const label = `taxCents(100, ${describe(basisPoints)})`;
    assert.equal(mathTaxCents(100, basisPoints), null, label);
    assert.equal(billingTaxCents(100, basisPoints), null, `${label} via the billing module`);
  }

  assert.equal(mathTaxCents(NaN, NaN), null, 'both arguments invalid');
  assert.equal(mathTaxCents(1.5, -1), null, 'both arguments invalid');
  assert.equal(mathTaxCents(-1, 10001), null, 'both arguments invalid');

  // Boundary values inside the accepted range must not be rejected.
  assert.notEqual(mathTaxCents(0, 0), null, 'zero amount at a zero rate is valid');
  assert.notEqual(mathTaxCents(MAX_SAFE, 10000), null, 'largest safe amount at a full rate is valid');
  assert.notEqual(mathTaxCents(-MAX_SAFE, 0), null, 'largest safe refund at a zero rate is valid');
});
