import assert from 'node:assert/strict';
import test from 'node:test';

import { add, taxCents as mathTaxCents } from '../src/math.mjs';
import { taxCents as billingTaxCents } from '../src/billing.mjs';

const DIVISOR = 10000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_SAFE_BIG = BigInt(MAX_SAFE);

function describe(value) {
  if (Object.is(value, -0)) return '-0';
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'number' || typeof value === 'string') return String(value);
  return Object.prototype.toString.call(value);
}

// Independent exact reference, used only by the tests. It never calls the
// production implementation: the scaled product is built with BigInt, the
// exact distances to the two adjacent multiples of 10000 are compared, and an
// exact tie takes the even quotient. The sign is restored afterwards and any
// zero result is normalized to positive zero.
function referenceTaxCents(cents, basisPoints) {
  assert.ok(
    Number.isSafeInteger(cents),
    `reference requires a safe integer amount, got ${describe(cents)}`,
  );
  assert.ok(
    Number.isSafeInteger(basisPoints),
    `reference requires a safe integer rate, got ${describe(basisPoints)}`,
  );
  assert.ok(
    basisPoints >= 0 && basisPoints <= 10000,
    `reference requires a rate within 0..10000, got ${describe(basisPoints)}`,
  );

  const magnitude = BigInt(cents < 0 ? -cents : cents);
  const product = magnitude * BigInt(basisPoints);

  const lowerQuotient = product / DIVISOR;
  const upperQuotient = lowerQuotient + 1n;
  const lowerDistance = product - lowerQuotient * DIVISOR;
  const upperDistance = upperQuotient * DIVISOR - product;

  let rounded;
  if (lowerDistance < upperDistance) {
    rounded = lowerQuotient;
  } else if (upperDistance < lowerDistance) {
    rounded = upperQuotient;
  } else {
    rounded = lowerQuotient % 2n === 0n ? lowerQuotient : upperQuotient;
  }

  if (rounded > MAX_SAFE_BIG) {
    throw new Error(`reference produced an unsafe magnitude: ${rounded}`);
  }
  if (rounded === 0n) {
    return 0;
  }
  const roundedMagnitude = Number(rounded);
  return cents < 0 ? -roundedMagnitude : roundedMagnitude;
}

function assertPositiveZero(actual, message) {
  assert.equal(typeof actual, 'number', `${message}: expected a number, got ${describe(actual)}`);
  assert.ok(Object.is(actual, 0), `${message}: expected +0, got ${describe(actual)}`);
}

function assertSameNumber(actual, expected, message) {
  assert.equal(typeof actual, 'number', `${message}: expected a number, got ${describe(actual)}`);
  if (expected === 0) {
    assertPositiveZero(actual, message);
    return;
  }
  assert.ok(
    Number.isSafeInteger(actual),
    `${message}: expected a safe integer, got ${describe(actual)}`,
  );
  assert.equal(actual, expected, message);
}

// Compares both public entry points against the exact reference.
function assertMatchesReference(cents, basisPoints) {
  const label = `taxCents(${describe(cents)}, ${describe(basisPoints)})`;
  const expected = referenceTaxCents(cents, basisPoints);
  const actual = mathTaxCents(cents, basisPoints);
  assertSameNumber(actual, expected, label);
  assertSameNumber(billingTaxCents(cents, basisPoints), expected, `${label} via src/billing.mjs`);
  return actual;
}

// Hand-derived expectations, additionally cross-checked against the reference
// so a bug in either formulation shows up.
function assertExplicit(cents, basisPoints, expected) {
  const label = `taxCents(${describe(cents)}, ${describe(basisPoints)})`;
  assertSameNumber(mathTaxCents(cents, basisPoints), expected, label);
  assertSameNumber(billingTaxCents(cents, basisPoints), expected, `${label} via src/billing.mjs`);
  assertSameNumber(referenceTaxCents(cents, basisPoints), expected, `${label} reference cross-check`);
}

function assertNull(cents, basisPoints) {
  const label = `taxCents(${describe(cents)}, ${describe(basisPoints)})`;
  assert.ok(mathTaxCents(cents, basisPoints) === null, `${label}: expected null from src/math.mjs`);
  assert.ok(
    billingTaxCents(cents, basisPoints) === null,
    `${label}: expected null from src/billing.mjs`,
  );
}

test('math.mjs re-exports the identical taxCents binding from billing.mjs', () => {
  assert.equal(typeof mathTaxCents, 'function');
  assert.equal(typeof billingTaxCents, 'function');
  assert.ok(
    mathTaxCents === billingTaxCents,
    'src/math.mjs and src/billing.mjs must expose the same function object',
  );
});

test('the existing add export keeps working', () => {
  assert.equal(add(2, 3), 5);
  assert.equal(add(-3, 2), -1);
  assert.equal(add(0, 7), 7);
});

test('exact half ties round to the even cent for charges', () => {
  // rate 5000: scaled value is cents / 2
  assertExplicit(1, 5000, 0);
  assertExplicit(3, 5000, 2);
  assertExplicit(5, 5000, 2);
  assertExplicit(7, 5000, 4);
  assertExplicit(9, 5000, 4);
  assertExplicit(11, 5000, 6);
  // rate 1000: scaled value is cents / 10, ties at cents ending in 5
  assertExplicit(5, 1000, 0);
  assertExplicit(15, 1000, 2);
  assertExplicit(25, 1000, 2);
  assertExplicit(35, 1000, 4);
});

test('exact half ties round to the even cent for refunds', () => {
  assertExplicit(-1, 5000, 0);
  assertExplicit(-3, 5000, -2);
  assertExplicit(-5, 5000, -2);
  assertExplicit(-7, 5000, -4);
  assertExplicit(-9, 5000, -4);
  assertExplicit(-11, 5000, -6);
  assertExplicit(-5, 1000, 0);
  assertExplicit(-15, 1000, -2);
  assertExplicit(-25, 1000, -2);
  assertExplicit(-35, 1000, -4);
});

test('non-tie values round to the nearest cent in both directions', () => {
  assertExplicit(1, 4999, 0);
  assertExplicit(1, 5001, 1);
  assertExplicit(3, 4999, 1);
  assertExplicit(3, 5001, 2);
  assertExplicit(-3, 4999, -1);
  assertExplicit(-3, 5001, -2);
  assertExplicit(12345, 7500, 9259);
  assertExplicit(-12345, 7500, -9259);
});

test('tiny refunds round away to positive zero', () => {
  assertExplicit(-1, 1, 0);
  assertExplicit(-1, 2500, 0);
  assertExplicit(-1, 4999, 0);
  assertExplicit(-1, 5000, 0);
  assertExplicit(-2, 2500, 0);
  assertExplicit(-3, 1666, 0);

  for (const basisPoints of [0, 1, 2, 100, 1000, 2499, 3333, 4999, 5000]) {
    assertPositiveZero(
      mathTaxCents(-1, basisPoints),
      `taxCents(-1, ${basisPoints}) must be +0`,
    );
    assertPositiveZero(
      billingTaxCents(-1, basisPoints),
      `taxCents(-1, ${basisPoints}) via src/billing.mjs must be +0`,
    );
  }

  // One step further and the refund becomes a real cent.
  assertExplicit(-1, 5001, -1);
  assertExplicit(-1, 9999, -1);
  assertExplicit(-1, 10000, -1);
});

test('tiny charges round away to positive zero', () => {
  assertExplicit(1, 1, 0);
  assertExplicit(1, 4999, 0);
  assertExplicit(1, 5000, 0);
  assertExplicit(2, 2500, 0);
  assertExplicit(1, 5001, 1);
  assertExplicit(1, 10000, 1);
});

test('a zero rate yields positive zero for every sign', () => {
  for (const cents of [0, -0, 1, -1, 5000, -5000, MAX_SAFE, -MAX_SAFE, 2 ** 52, -(2 ** 52)]) {
    assertPositiveZero(mathTaxCents(cents, 0), `taxCents(${describe(cents)}, 0)`);
    assertPositiveZero(
      billingTaxCents(cents, 0),
      `taxCents(${describe(cents)}, 0) via src/billing.mjs`,
    );
  }
});

test('negative zero is a valid input and the output is positive zero', () => {
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    const result = mathTaxCents(-0, basisPoints);
    assert.equal(typeof result, 'number', `taxCents(-0, ${basisPoints}) must not be null`);
    assertPositiveZero(result, `taxCents(-0, ${basisPoints})`);
    assert.ok(!Object.is(result, -0), `taxCents(-0, ${basisPoints}) must not be -0`);
    assert.ok(result === 0, `taxCents(-0, ${basisPoints}) must equal zero`);
    assertPositiveZero(
      billingTaxCents(-0, basisPoints),
      `taxCents(-0, ${basisPoints}) via src/billing.mjs`,
    );
  }
});

test('invalid inputs return null', () => {
  const invalidCases = [
    [NaN, 5000],
    [Infinity, 5000],
    [-Infinity, 5000],
    [1.5, 5000],
    [Number.MIN_VALUE, 5000],
    [1e21, 5000],
    [MAX_SAFE + 1, 5000],
    [-(MAX_SAFE + 1), 5000],
    ['1', 5000],
    [null, 5000],
    [undefined, 5000],
    [{}, 5000],
    [[], 5000],
    [1n, 5000],
    [true, 5000],
    [1, 0.5],
    [1, NaN],
    [1, Infinity],
    [1, -1],
    [1, 10001],
    [1, MAX_SAFE],
    [1, '5000'],
    [1, null],
    [1, undefined],
    [1, true],
    [1, 5000n],
  ];

  for (const [cents, basisPoints] of invalidCases) {
    assertNull(cents, basisPoints);
  }

  assert.ok(mathTaxCents() === null, 'taxCents() must be null');
  assert.ok(mathTaxCents(1) === null, 'taxCents(1) must be null');
});

test('boundary rates 0 and 10000 are accepted', () => {
  assertMatchesReference(123456789, 0);
  assertMatchesReference(-123456789, 10000);
  assertPositiveZero(mathTaxCents(123456789, 0), 'taxCents(123456789, 0)');
  assert.equal(mathTaxCents(123456789, 10000), 123456789);
  assert.equal(mathTaxCents(-123456789, 10000), -123456789);
});

test('largest safe integers stay exact at rates 9999 and 10000', () => {
  for (const magnitude of [MAX_SAFE, 2 ** 52]) {
    for (const sign of [1, -1]) {
      for (const basisPoints of [9999, 10000]) {
        assertMatchesReference(sign * magnitude, basisPoints);
      }
    }
  }

  // A 100% rate is the identity on safe integers.
  assert.equal(mathTaxCents(MAX_SAFE, 10000), MAX_SAFE);
  assert.equal(mathTaxCents(-MAX_SAFE, 10000), -MAX_SAFE);
  assert.equal(mathTaxCents(2 ** 52, 10000), 2 ** 52);
  assert.equal(mathTaxCents(-(2 ** 52), 10000), -(2 ** 52));

  // The intermediate product really does leave the safe range, and the
  // returned magnitude is still the nearest multiple of 10000 to it.
  const product = MAX_SAFE_BIG * 9999n;
  assert.ok(product > MAX_SAFE_BIG, 'intermediate product must exceed Number.MAX_SAFE_INTEGER');
  const actual = mathTaxCents(MAX_SAFE, 9999);
  assert.ok(Number.isSafeInteger(actual));
  const delta = product - BigInt(actual) * DIVISOR;
  assert.ok(
    delta >= -5000n && delta <= 5000n,
    `result must be the nearest cent to the exact product, delta was ${delta}`,
  );
});

test('exact ties at the largest safe magnitude round to the even cent', () => {
  const product = MAX_SAFE_BIG * 5000n;
  assert.equal(product % DIVISOR, 5000n, 'MAX_SAFE at rate 5000 is an exact half tie');

  // MAX_SAFE is odd, so the exact half tie sits between (MAX_SAFE - 1) / 2 and
  // (MAX_SAFE + 1) / 2; the even neighbour is (MAX_SAFE + 1) / 2.
  const evenNeighbour = (MAX_SAFE + 1) / 2;
  assert.ok(Number.isSafeInteger(evenNeighbour));
  assert.equal(evenNeighbour % 2, 0);
  assert.equal(evenNeighbour * 2, MAX_SAFE + 1);

  assertSameNumber(mathTaxCents(MAX_SAFE, 5000), evenNeighbour, 'taxCents(MAX_SAFE, 5000)');
  assertSameNumber(mathTaxCents(-MAX_SAFE, 5000), -evenNeighbour, 'taxCents(-MAX_SAFE, 5000)');
  assertMatchesReference(MAX_SAFE, 5000);
  assertMatchesReference(-MAX_SAFE, 5000);
});

test('sweep of signed cents and rates matches the exact reference and never returns -0', () => {
  const rates = [
    0, 1, 2, 3, 250, 1000, 2499, 2500, 4999, 5000, 5001, 7500, 9998, 9999, 10000,
  ];
  for (let cents = -120; cents <= 120; cents += 1) {
    for (const basisPoints of rates) {
      const result = assertMatchesReference(cents, basisPoints);
      if (result === 0) {
        assert.ok(
          Object.is(result, 0),
          `taxCents(${cents}, ${basisPoints}) must be +0, got ${describe(result)}`,
        );
      }
    }
  }
});

test('deterministic pseudo-random large magnitudes match the exact reference', () => {
  let state = 0x2545f491;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };

  for (let i = 0; i < 500; i += 1) {
    const high = BigInt(next());
    const low = BigInt(next());
    const magnitudeBig = ((high << 32n) | low) % (MAX_SAFE_BIG + 1n);
    const magnitude = Number(magnitudeBig);
    assert.ok(Number.isSafeInteger(magnitude));

    const sign = next() % 2 === 0 ? 1 : -1;
    const basisPoints = next() % 10001;

    const result = assertMatchesReference(sign * magnitude, basisPoints);
    if (result === 0) {
      assert.ok(Object.is(result, 0), `taxCents(${sign * magnitude}, ${basisPoints}) must be +0`);
    }
  }
});
