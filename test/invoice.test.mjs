import assert from 'node:assert/strict';
import test from 'node:test';
import { add, invoiceCents, taxCents } from '../src/math.mjs';
import { invoiceCents as billingInvoiceCents } from '../src/billing.mjs';

const SCALE = 10000n;
const HALF = 5000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_SAFE_BIG = BigInt(MAX_SAFE);
const MIN_SAFE_BIG = -MAX_SAFE_BIG;

// Independent exact reference. It never calls production code: the scaled
// product is compared with its two adjacent multiples of 10000, an exact tie
// picks the even quotient, the sign is restored afterwards and a zero result
// is normalized to positive zero.
const referenceTax = (cents, basisPoints) => {
  const scaled = BigInt(cents) * BigInt(basisPoints);
  const negative = scaled < 0n;
  const magnitude = negative ? -scaled : scaled;
  const lower = (magnitude / SCALE) * SCALE;
  const upper = lower + SCALE;
  const toLower = magnitude - lower;
  const toUpper = upper - magnitude;
  const isTie = toLower === toUpper;

  let chosenMultiple = lower;
  if (toUpper < toLower) {
    chosenMultiple = upper;
  } else if (isTie) {
    const lowerQuotient = lower / SCALE;
    chosenMultiple = lowerQuotient % 2n === 0n ? lower : upper;
  }

  const quotient = chosenMultiple / SCALE;
  const value = quotient === 0n ? 0 : Number(quotient) * (negative ? -1 : 1);
  return { scaled, magnitude, lower, upper, toLower, toUpper, isTie, quotient, negative, value };
};

// Every vector is classified at runtime from the exact BigInt total, never
// from the magnitude of the inputs.
const classify = (cents, basisPoints) => {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return { kind: 'invalid', expected: null, total: null, tax: null };
  }
  if (basisPoints < 0 || basisPoints > 10000) {
    return { kind: 'invalid', expected: null, total: null, tax: null };
  }

  const tax = referenceTax(cents, basisPoints);
  const total = BigInt(cents) + BigInt(tax.value);
  if (total > MAX_SAFE_BIG || total < MIN_SAFE_BIG) {
    return { kind: 'overflow', expected: null, total, tax };
  }
  return { kind: 'safe', expected: total === 0n ? 0 : Number(total), total, tax };
};

const assertMatchesReference = (cents, basisPoints) => {
  const label = `invoiceCents(${String(cents)}, ${String(basisPoints)})`;
  const classification = classify(cents, basisPoints);
  const { kind, expected } = classification;
  const actual = invoiceCents(cents, basisPoints);

  if (expected === null) {
    assert.strictEqual(actual, null, `${label} should be null (${kind})`);
    return { ...classification, actual };
  }

  assert.equal(typeof actual, 'number', `${label} should be a number`);
  assert.ok(Number.isSafeInteger(actual), `${label} should be a safe integer`);
  assert.ok(Object.is(actual, expected), `${label} should equal the exact reference`);
  if (expected === 0) {
    assert.ok(Object.is(actual, 0), `${label} should be positive zero`);
    assert.ok(!Object.is(actual, -0), `${label} must not be negative zero`);
  }
  return { ...classification, actual };
};

test('math re-exports the identical invoiceCents function and keeps prior exports', () => {
  assert.equal(typeof invoiceCents, 'function');
  assert.equal(invoiceCents, billingInvoiceCents);
  assert.equal(typeof taxCents, 'function');
  assert.equal(typeof add, 'function');
  assert.equal(add(2, 3), 5);
});

test('rate 5000 examples add the rounded tax to the original cents', () => {
  // Hand-derived small values: tax is +0, 2, +0 and -2 respectively.
  assert.equal(invoiceCents(1, 5000), 1);
  assert.equal(invoiceCents(3, 5000), 5);
  assert.equal(invoiceCents(-1, 5000), -1);
  assert.equal(invoiceCents(-3, 5000), -5);

  for (const [cents, basisPoints] of [[1, 5000], [3, 5000], [-1, 5000], [-3, 5000]]) {
    assertMatchesReference(cents, basisPoints);
  }
});

test('half ties round to the even cent in both directions for charges and refunds', () => {
  const rates = [1, 2, 3, 250, 2500, 5000, 7500, 9999, 10000];
  const counts = { chargeUp: 0, chargeDown: 0, refundUp: 0, refundDown: 0 };

  for (const basisPoints of rates) {
    for (let cents = 1; cents <= 20000; cents += 1) {
      const probe = referenceTax(cents, basisPoints);
      if (!probe.isTie) continue;
      const lowerQuotient = probe.lower / SCALE;

      for (const signed of [cents, -cents]) {
        const label = `tie invoiceCents(${signed}, ${basisPoints})`;
        const { kind, tax } = assertMatchesReference(signed, basisPoints);

        assert.equal(kind, 'safe', `${label} should stay inside the safe range`);
        assert.ok(tax.isTie, `${label} must be an exact half tie`);
        assert.equal(tax.toLower, HALF, `${label} must sit half a cent above the lower multiple`);
        assert.equal(tax.toUpper, HALF, `${label} must sit half a cent below the upper multiple`);

        const chosen = tax.quotient;
        const roundedUp = chosen === lowerQuotient + 1n;
        const roundedDown = chosen === lowerQuotient;
        assert.ok(roundedUp || roundedDown, `${label} must pick an adjacent cent`);
        assert.equal(chosen % 2n, 0n, `${label} must land on an even quotient`);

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
      const { kind, actual } = assertMatchesReference(cents, basisPoints);
      assert.equal(kind, 'safe', `invoiceCents(${cents}, ${basisPoints}) should be safe`);
      assert.ok(actual < 0, `invoiceCents(${cents}, ${basisPoints}) must stay negative`);
      assert.ok(!Object.is(actual, -0), `invoiceCents(${cents}, ${basisPoints}) must not be -0`);
    }
  }

  assert.equal(invoiceCents(-1, 5000), -1);
  assert.equal(invoiceCents(-3, 5000), -5);
  assert.equal(invoiceCents(-1, 10000), -2);
});

test('a zero rate returns cents unchanged and zero stays positive zero', () => {
  assert.equal(invoiceCents(5, 0), 5);
  assert.equal(invoiceCents(-7, 0), -7);

  const values = [0, -0, 1, -1, 7, -7, 12345, -12345, 2 ** 52, -(2 ** 52), MAX_SAFE, -MAX_SAFE];
  for (const cents of values) {
    const { kind } = assertMatchesReference(cents, 0);
    assert.equal(kind, 'safe', `invoiceCents(${String(cents)}, 0) should be safe`);
    const actual = invoiceCents(cents, 0);
    if (cents === 0) {
      assert.ok(Object.is(actual, 0), `invoiceCents(${String(cents)}, 0) must be +0`);
      assert.ok(!Object.is(actual, -0), `invoiceCents(${String(cents)}, 0) must not be -0`);
    } else {
      assert.equal(actual, cents, `invoiceCents(${String(cents)}, 0) must be the identity`);
    }
  }
});

test('negative zero is a valid input and normalizes to positive zero', () => {
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    const actual = invoiceCents(-0, basisPoints);
    assert.ok(Object.is(actual, 0), `invoiceCents(-0, ${basisPoints}) must be +0`);
    assert.ok(!Object.is(actual, -0), `invoiceCents(-0, ${basisPoints}) must not be -0`);
    assertMatchesReference(-0, basisPoints);
  }
  assert.ok(Object.is(invoiceCents(-0, 5000), invoiceCents(0, 5000)));
  assert.ok(Object.is(invoiceCents(0, 5000), 0));
});

test('2**52 and MAX_SAFE_INTEGER at 9999 and 10000 are classified from exact sums', () => {
  const values = [2 ** 52, -(2 ** 52), MAX_SAFE, -MAX_SAFE];
  const seen = { safe: 0, overflow: 0 };

  for (const cents of values) {
    for (const basisPoints of [9999, 10000]) {
      const { kind, total } = assertMatchesReference(cents, basisPoints);
      seen[kind] += 1;

      const product = BigInt(cents) * BigInt(basisPoints);
      assert.ok(
        product > MAX_SAFE_BIG || product < MIN_SAFE_BIG,
        `the intermediate product for (${cents}, ${basisPoints}) must exceed the safe range`,
      );
      assert.ok(
        total > MAX_SAFE_BIG || total < MIN_SAFE_BIG || (total <= MAX_SAFE_BIG && total >= MIN_SAFE_BIG),
        'the exact total must be classified by comparing it with the safe bounds',
      );
    }
  }

  assert.ok(seen.safe > 0, 'expected at least one safe large vector');
  assert.ok(seen.overflow > 0, 'expected at least one overflowing large vector');
});

test('2**52 at 9999 still fits while 2**52 at 10000 overflows, mirrored for refunds', () => {
  for (const cents of [2 ** 52, -(2 ** 52)]) {
    const fitting = classify(cents, 9999);
    assert.equal(fitting.kind, 'safe', `invoiceCents(${cents}, 9999) should fit`);
    assert.ok(fitting.total <= MAX_SAFE_BIG && fitting.total >= MIN_SAFE_BIG);
    assert.equal(invoiceCents(cents, 9999), fitting.expected);

    const overflowing = classify(cents, 10000);
    assert.equal(overflowing.kind, 'overflow', `invoiceCents(${cents}, 10000) should overflow`);
    assert.ok(overflowing.total > MAX_SAFE_BIG || overflowing.total < MIN_SAFE_BIG);
    assert.equal(invoiceCents(cents, 10000), null);
  }

  // Derived relations, not transcribed literals.
  assert.equal(BigInt(2 ** 52) * 2n, MAX_SAFE_BIG + 1n);
  assert.equal(BigInt(-(2 ** 52)) * 2n, MIN_SAFE_BIG - 1n);
});

test('the safe-integer boundary is inclusive in both directions', () => {
  for (const cents of [MAX_SAFE, -MAX_SAFE]) {
    const boundary = classify(cents, 0);
    assert.equal(boundary.kind, 'safe', `invoiceCents(${cents}, 0) must be accepted`);
    assert.equal(boundary.total, BigInt(cents));
    assert.equal(invoiceCents(cents, 0), cents);
    assert.ok(Number.isSafeInteger(invoiceCents(cents, 0)));
  }

  const justPast = classify(2 ** 52, 10000);
  assert.equal(justPast.total, MAX_SAFE_BIG + 1n);
  assert.equal(justPast.kind, 'overflow');
  assert.equal(invoiceCents(2 ** 52, 10000), null);

  const justPastNegative = classify(-(2 ** 52), 10000);
  assert.equal(justPastNegative.total, MIN_SAFE_BIG - 1n);
  assert.equal(justPastNegative.kind, 'overflow');
  assert.equal(invoiceCents(-(2 ** 52), 10000), null);
});

test('a broad grid of cents and rates matches the exact reference', () => {
  const rates = [
    0, 1, 2, 3, 7, 33, 125, 250, 499, 500, 999, 1000, 2500, 3333, 4999, 5000, 5001, 6667,
    7500, 9000, 9998, 9999, 10000,
  ];
  for (const basisPoints of rates) {
    for (let cents = -250; cents <= 250; cents += 1) {
      const { kind } = assertMatchesReference(cents, basisPoints);
      assert.equal(kind, 'safe', `invoiceCents(${cents}, ${basisPoints}) should be safe`);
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
        invoiceCents(cents, basisPoints),
        null,
        `invoiceCents(${String(cents)}, ${basisPoints}) should be null`,
      );
      assert.strictEqual(billingInvoiceCents(cents, basisPoints), null);
    }
  }

  for (const basisPoints of invalidRates) {
    for (const cents of [0, 100, -100, MAX_SAFE, -MAX_SAFE]) {
      assert.strictEqual(
        invoiceCents(cents, basisPoints),
        null,
        `invoiceCents(${cents}, ${String(basisPoints)}) should be null`,
      );
      assert.strictEqual(billingInvoiceCents(cents, basisPoints), null);
    }
  }

  assert.strictEqual(invoiceCents(1.5, -1), null);
  assert.strictEqual(invoiceCents(NaN, NaN), null);
});
