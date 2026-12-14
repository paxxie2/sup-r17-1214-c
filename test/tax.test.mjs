import assert from 'node:assert/strict';
import test from 'node:test';
import { taxCents } from '../src/math.mjs';
import { taxCents as billingTaxCents } from '../src/billing.mjs';

const SCALE = 10000n;
const HALF = 5000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

// Independent exact reference: nearest cent to |cents * basisPoints| / 10000,
// exact ties resolved to the even quotient, sign restored afterwards and any
// zero result normalized to positive zero. It never calls production code.
const referenceTaxCents = (cents, basisPoints) => {
  const scaled = BigInt(cents) * BigInt(basisPoints);
  const negative = scaled < 0n;
  const magnitude = negative ? -scaled : scaled;
  const lower = (magnitude / SCALE) * SCALE;
  const upper = lower + SCALE;
  const toLower = magnitude - lower;
  const toUpper = upper - magnitude;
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
  if (quotient === 0n) return 0;
  const value = Number(quotient);
  return negative ? -value : value;
};

const assertMatchesReference = (cents, basisPoints) => {
  const label = `taxCents(${cents}, ${basisPoints})`;
  const expected = referenceTaxCents(cents, basisPoints);
  const actual = taxCents(cents, basisPoints);
  assert.equal(actual, expected, `${label} should equal the exact reference`);
  assert.ok(Number.isSafeInteger(actual), `${label} should be a safe integer`);
  assert.ok(
    Math.abs(actual) <= Math.abs(cents),
    `${label} should never exceed the input magnitude`,
  );
  if (expected === 0) {
    assert.ok(Object.is(actual, 0), `${label} should be positive zero`);
    assert.ok(!Object.is(actual, -0), `${label} must not be negative zero`);
  }
};

test('math re-exports the identical taxCents function from billing', () => {
  assert.equal(typeof taxCents, 'function');
  assert.equal(taxCents, billingTaxCents);
});

test('ticket examples at 5000 basis points', () => {
  assert.ok(Object.is(taxCents(1, 5000), 0), '1 cent at 5000 bp is +0');
  assert.ok(!Object.is(taxCents(1, 5000), -0), 'must not be negative zero');
  assert.equal(taxCents(3, 5000), 2);
  assert.ok(Object.is(taxCents(-1, 5000), 0), '-1 cent at 5000 bp is +0');
  assert.ok(!Object.is(taxCents(-1, 5000), -0), 'must not be negative zero');
  assert.equal(taxCents(-3, 5000), -2);
});

test('half ties round to the even cent in both directions for charges and refunds', () => {
  const rates = [1, 2, 3, 250, 2500, 5000, 7500, 9999, 10000];
  const counts = { chargeUp: 0, chargeDown: 0, refundUp: 0, refundDown: 0 };

  for (const basisPoints of rates) {
    for (let cents = 1; cents <= 20000; cents += 1) {
      const scaled = BigInt(cents) * BigInt(basisPoints);
      if (scaled % SCALE !== HALF) continue;
      const lowerQuotient = scaled / SCALE;

      for (const signed of [cents, -cents]) {
        const expected = referenceTaxCents(signed, basisPoints);
        const actual = taxCents(signed, basisPoints);
        const label = `tie taxCents(${signed}, ${basisPoints})`;

        assert.equal(actual, expected, `${label} should equal the exact reference`);
        if (expected === 0) {
          assert.ok(Object.is(actual, 0), `${label} should be positive zero`);
        }

        const chosen = BigInt(Math.abs(expected));
        const roundedUp = chosen === lowerQuotient + 1n;
        const roundedDown = chosen === lowerQuotient;
        assert.ok(roundedUp || roundedDown, `${label} must pick an adjacent cent`);
        assert.equal(chosen % 2n, 0n, `${label} must land on an even quotient`);

        const landed = chosen * SCALE;
        const distance = scaled > landed ? scaled - landed : landed - scaled;
        assert.equal(distance, HALF, `${label} must stay exactly half a cent away`);

        const key = `${signed > 0 ? 'charge' : 'refund'}${roundedUp ? 'Up' : 'Down'}`;
        counts[key] += 1;
      }
    }
  }

  for (const [key, total] of Object.entries(counts)) {
    assert.ok(total > 0, `expected at least one ${key} tie case to be exercised`);
  }
});

test('tiny refunds keep their sign and never produce negative zero', () => {
  const refunds = [-1, -2, -3, -5, -7, -9];
  const rates = [0, 1, 2, 4999, 5000, 5001, 7500, 9999, 10000];

  for (const cents of refunds) {
    for (const basisPoints of rates) {
      assertMatchesReference(cents, basisPoints);
      const actual = taxCents(cents, basisPoints);
      if (actual === 0) {
        assert.ok(Object.is(actual, 0), `taxCents(${cents}, ${basisPoints}) must be +0`);
      } else {
        assert.ok(actual < 0, `taxCents(${cents}, ${basisPoints}) must stay negative`);
      }
    }
  }

  assert.ok(Object.is(taxCents(-1, 5000), 0));
  assert.equal(taxCents(-1, 9999), -1);
  assert.equal(taxCents(-1, 10000), -1);
  assert.equal(taxCents(-2, 5000), -1);
  assert.equal(taxCents(-3, 5000), -2);
});

test('a zero rate yields positive zero for every sign of cents', () => {
  const values = [0, -0, 1, -1, 7, -7, 12345, -12345, 2 ** 52, -(2 ** 52), MAX_SAFE, -MAX_SAFE];
  for (const cents of values) {
    const actual = taxCents(cents, 0);
    assert.ok(Object.is(actual, 0), `taxCents(${cents}, 0) must be +0`);
    assert.ok(!Object.is(actual, -0), `taxCents(${cents}, 0) must not be -0`);
    assertMatchesReference(cents, 0);
  }
});

test('negative zero is a valid input and normalizes to positive zero', () => {
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    const actual = taxCents(-0, basisPoints);
    assert.ok(Object.is(actual, 0), `taxCents(-0, ${basisPoints}) must be +0`);
    assert.ok(!Object.is(actual, -0), `taxCents(-0, ${basisPoints}) must not be -0`);
    assert.ok(!Object.is(actual, -0) && Object.is(actual, 0));
  }
  assert.ok(Object.is(taxCents(0, 5000), 0));
  assert.ok(Object.is(taxCents(-0, 5000), taxCents(0, 5000)));
});

test('largest safe integers and 2**52 stay exact at 9999 and 10000 basis points', () => {
  const values = [
    MAX_SAFE,
    -MAX_SAFE,
    MAX_SAFE - 1,
    -(MAX_SAFE - 1),
    2 ** 52,
    -(2 ** 52),
    2 ** 52 + 1,
    -(2 ** 52 + 1),
  ];

  for (const cents of values) {
    for (const basisPoints of [9999, 10000]) {
      const exactProduct = BigInt(cents) * BigInt(basisPoints);
      const beyondSafe = exactProduct > BigInt(MAX_SAFE) || exactProduct < -BigInt(MAX_SAFE);
      assert.ok(beyondSafe, 'this case must exceed Number.MAX_SAFE_INTEGER in the product');

      const expected = referenceTaxCents(cents, basisPoints);
      const actual = taxCents(cents, basisPoints);
      assert.equal(actual, expected, `taxCents(${cents}, ${basisPoints})`);
      assert.ok(Number.isSafeInteger(actual));
      assert.ok(Math.abs(actual) <= Math.abs(cents));

      if (basisPoints === 10000) {
        assert.equal(actual, cents === 0 ? 0 : cents, 'a 10000 bp rate is the identity');
      }
    }
  }
});

test('every rate is exact for small signed cents', () => {
  for (const cents of [-3, -2, -1, -0, 0, 1, 2, 3]) {
    for (let basisPoints = 0; basisPoints <= 10000; basisPoints += 1) {
      assertMatchesReference(cents, basisPoints);
    }
  }
});

test('a broad grid of cents and rates matches the exact reference', () => {
  const rates = [
    0, 1, 2, 3, 7, 33, 125, 250, 499, 500, 999, 1000, 2500, 3333, 4999, 5000, 5001, 6667,
    7500, 9000, 9998, 9999, 10000,
  ];
  for (const basisPoints of rates) {
    for (let cents = -250; cents <= 250; cents += 1) {
      assertMatchesReference(cents, basisPoints);
    }
  }
});

test('invalid input returns null', () => {
  const invalidCents = [
    1.5,
    -0.5,
    NaN,
    Infinity,
    -Infinity,
    '5',
    null,
    undefined,
    {},
    [],
    5n,
    true,
    MAX_SAFE + 1,
    -(MAX_SAFE + 1),
    2 ** 53,
    -(2 ** 53),
  ];
  const invalidRates = [
    -1,
    -0.5,
    -10000,
    10001,
    10000.0000001,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    '5000',
    null,
    undefined,
    {},
    [],
    5000n,
    2 ** 53,
  ];

  for (const cents of invalidCents) {
    for (const basisPoints of [0, 5000, 10000]) {
      assert.strictEqual(
        taxCents(cents, basisPoints),
        null,
        `taxCents(${String(cents)}, ${basisPoints}) should be null`,
      );
    }
  }

  for (const basisPoints of invalidRates) {
    for (const cents of [0, 100, -100, MAX_SAFE, -MAX_SAFE]) {
      assert.strictEqual(
        taxCents(cents, basisPoints),
        null,
        `taxCents(${cents}, ${String(basisPoints)}) should be null`,
      );
    }
  }

  assert.strictEqual(taxCents(1.5, -1), null);
  assert.strictEqual(taxCents(NaN, NaN), null);
  assert.strictEqual(billingTaxCents(1.5, 5000), null);
});
