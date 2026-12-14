import assert from 'node:assert/strict';
import test from 'node:test';
import { add, invoiceCents, taxCents } from '../src/math.mjs';
import { invoiceCents as billingInvoiceCents, taxCents as billingTaxCents } from '../src/billing.mjs';

const SCALE = 10000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_SAFE_BIG = BigInt(MAX_SAFE);
const IMPLEMENTATIONS = [
  ['math.invoiceCents', invoiceCents],
  ['billing.invoiceCents', billingInvoiceCents],
];

// Independent exact reference, deliberately sharing no code with src/. It works
// only in BigInt, rounds |cents| * basisPoints by comparing its exact distances
// to the two adjacent multiples of 10000, takes the even quotient on a tie,
// restores the sign of the tax, adds the untouched principal and finally
// classifies the exact total against the inclusive +/-MAX_SAFE_INTEGER bounds.
function referenceTaxBig(cents, basisPoints) {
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

  const signed = cents < 0 ? -quotient : quotient;
  return signed === 0n ? 0n : signed;
}

function referenceInvoice(cents, basisPoints) {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(basisPoints)) {
    return { valid: false, total: null, withinBounds: false, expected: null };
  }
  if (basisPoints < 0 || basisPoints > 10000) {
    return { valid: false, total: null, withinBounds: false, expected: null };
  }

  const total = BigInt(cents) + referenceTaxBig(cents, basisPoints);
  const withinBounds = total >= -MAX_SAFE_BIG && total <= MAX_SAFE_BIG;
  const expected = !withinBounds ? null : total === 0n ? 0 : Number(total);
  return { valid: true, total, withinBounds, expected };
}

function assertInvoiceValue(cents, basisPoints, expected) {
  for (const [label, invoiceCentsFn] of IMPLEMENTATIONS) {
    const actual = invoiceCentsFn(cents, basisPoints);
    const where = `${label}(${String(cents)}, ${String(basisPoints)})`;
    if (expected === null) {
      assert.ok(actual === null, `${where} should be null, got ${actual}`);
    } else if (expected === 0) {
      assert.ok(Object.is(actual, 0), `${where} should be +0, got ${actual}`);
    } else {
      assert.ok(Object.is(actual, expected), `${where} should be ${expected}, got ${actual}`);
    }
  }
}

function assertMatchesReference(cents, basisPoints) {
  const ref = referenceInvoice(cents, basisPoints);
  for (const [label, invoiceCentsFn] of IMPLEMENTATIONS) {
    const actual = invoiceCentsFn(cents, basisPoints);
    const where = `${label}(${String(cents)}, ${String(basisPoints)})`;

    if (!ref.valid) {
      assert.ok(actual === null, `${where} should be null for invalid input, got ${actual}`);
      continue;
    }

    if (!ref.withinBounds) {
      assert.ok(
        ref.total > MAX_SAFE_BIG || ref.total < -MAX_SAFE_BIG,
        `${where}: the overflow category must come from the exact total comparison`,
      );
      assert.ok(
        actual === null,
        `${where} should be null because exact total ${ref.total} is outside the safe bounds, got ${actual}`,
      );
      continue;
    }

    if (ref.total === 0n) {
      assert.ok(Object.is(actual, 0), `${where} should be +0, got ${actual}`);
      assert.ok(!Object.is(actual, -0), `${where} must not be -0`);
      continue;
    }

    assert.ok(Object.is(actual, ref.expected), `${where} should be ${ref.expected}, got ${actual}`);
    assert.ok(Number.isSafeInteger(actual), `${where} must return a safe integer`);
  }
}

test('math and billing expose the same invoiceCents binding and keep add and taxCents', () => {
  assert.equal(typeof invoiceCents, 'function');
  assert.equal(typeof billingInvoiceCents, 'function');
  assert.ok(invoiceCents === billingInvoiceCents);
  assert.ok(taxCents === billingTaxCents);
  assert.equal(add(-3, 2), -1);
  assert.equal(add(0, 7), 7);
  assert.equal(taxCents(3, 5000), 2);
});

test('reference reproduces the documented tie examples and boundary totals', () => {
  assert.equal(referenceTaxBig(1, 5000), 0n);
  assert.equal(referenceTaxBig(3, 5000), 2n);
  assert.equal(referenceTaxBig(-1, 5000), 0n);
  assert.equal(referenceTaxBig(-3, 5000), -2n);

  assert.equal(referenceInvoice(1, 5000).expected, 1);
  assert.equal(referenceInvoice(3, 5000).expected, 5);
  assert.equal(referenceInvoice(-1, 5000).expected, -1);
  assert.equal(referenceInvoice(-3, 5000).expected, -5);

  assert.ok(referenceInvoice(2 ** 52, 9999).withinBounds);
  assert.ok(referenceInvoice(-(2 ** 52), 9999).withinBounds);
  assert.equal(referenceInvoice(2 ** 52, 10000).expected, null);
  assert.equal(referenceInvoice(-(2 ** 52), 10000).expected, null);
});

test('half ties round the tax to even for charges and refunds and keep the principal', () => {
  const vectors = [
    [1, 5000, 1],
    [3, 5000, 5],
    [5, 5000, 7],
    [7, 5000, 11],
    [9, 5000, 13],
    [-1, 5000, -1],
    [-3, 5000, -5],
    [-5, 5000, -7],
    [-7, 5000, -11],
    [-9, 5000, -13],
  ];
  for (const [cents, basisPoints, expected] of vectors) {
    assertInvoiceValue(cents, basisPoints, expected);
    assertMatchesReference(cents, basisPoints);
  }
});

test('non-tie fractions round the tax to the nearest cent in both directions', () => {
  const vectors = [
    [2, 5000, 3],
    [4, 5000, 6],
    [-2, 5000, -3],
    [-4, 5000, -6],
    [1, 2500, 1],
    [3, 2500, 4],
    [-3, 2500, -4],
    [1, 7500, 2],
    [-1, 7500, -2],
    [3, 1666, 3],
    [3, 1667, 4],
    [-3, 1666, -3],
    [-3, 1667, -4],
  ];
  for (const [cents, basisPoints, expected] of vectors) {
    assertInvoiceValue(cents, basisPoints, expected);
    assertMatchesReference(cents, basisPoints);
  }
});

test('tiny refunds keep their principal even when the tax collapses to zero', () => {
  const vectors = [
    [-1, 1, -1],
    [-1, 4999, -1],
    [-1, 5000, -1],
    [-2, 2500, -2],
    [-3, 1666, -3],
    [-5, 1, -5],
    [-1, 0, -1],
    [-3, 3333, -4],
    [-1, 7500, -2],
    [-1, 9999, -2],
    [-3, 1667, -4],
  ];
  for (const [cents, basisPoints, expected] of vectors) {
    assertInvoiceValue(cents, basisPoints, expected);
    assertMatchesReference(cents, basisPoints);
  }
});

test('negative zero input is valid and the invoice is positive zero', () => {
  for (const [label, invoiceCentsFn] of IMPLEMENTATIONS) {
    for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
      const actual = invoiceCentsFn(-0, basisPoints);
      assert.ok(Object.is(actual, 0), `${label}(-0, ${basisPoints}) should be +0, got ${actual}`);
      assert.ok(!Object.is(actual, -0), `${label}(-0, ${basisPoints}) must not be -0`);

      const positive = invoiceCentsFn(0, basisPoints);
      assert.ok(Object.is(positive, 0), `${label}(0, ${basisPoints}) should be +0, got ${positive}`);
    }
  }
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    assertMatchesReference(-0, basisPoints);
    assertMatchesReference(0, basisPoints);
  }
});

test('a zero rate is the identity and the safe bounds stay inclusive', () => {
  const centsValues = [0, -0, 1, -1, 3, -3, 2 ** 52, -(2 ** 52), MAX_SAFE, -MAX_SAFE];
  for (const cents of centsValues) {
    assertInvoiceValue(cents, 0, cents === 0 ? 0 : cents);
    assertMatchesReference(cents, 0);
  }

  const upper = referenceInvoice(MAX_SAFE, 0);
  const lower = referenceInvoice(-MAX_SAFE, 0);
  assert.equal(upper.total, MAX_SAFE_BIG);
  assert.ok(upper.withinBounds);
  assert.equal(lower.total, -MAX_SAFE_BIG);
  assert.ok(lower.withinBounds);

  for (const [label, invoiceCentsFn] of IMPLEMENTATIONS) {
    assert.ok(Object.is(invoiceCentsFn(MAX_SAFE, 0), MAX_SAFE), `${label} must accept an exact upper bound total`);
    assert.ok(Object.is(invoiceCentsFn(-MAX_SAFE, 0), -MAX_SAFE), `${label} must accept an exact lower bound total`);
  }
});

test('largest safe integers and 2**52 at rates 9999 and 10000 follow the exact BigInt totals', () => {
  const centsValues = [MAX_SAFE, -MAX_SAFE, 2 ** 52, -(2 ** 52)];
  for (const cents of centsValues) {
    for (const basisPoints of [9999, 10000]) {
      const ref = referenceInvoice(cents, basisPoints);
      assert.ok(ref.valid);

      if (ref.withinBounds) {
        assert.ok(ref.total >= -MAX_SAFE_BIG && ref.total <= MAX_SAFE_BIG);
        assert.ok(ref.expected !== null);
        assert.ok(Number.isSafeInteger(ref.expected));
      } else {
        assert.ok(ref.total > MAX_SAFE_BIG || ref.total < -MAX_SAFE_BIG);
        assert.equal(ref.expected, null);
      }

      const product = BigInt(Math.abs(cents)) * BigInt(basisPoints);
      assert.ok(product > MAX_SAFE_BIG, 'vector must exercise products above the safe range');

      if (basisPoints === 10000) {
        assert.equal(ref.total, BigInt(cents) * 2n, 'a 100% rate must double the principal exactly');
      }
      if (ref.expected !== null) {
        assert.equal(Math.sign(ref.expected), Math.sign(cents));
        assert.ok(Math.abs(ref.expected) >= Math.abs(cents));
      }

      assertMatchesReference(cents, basisPoints);
    }
  }
});

test('the 2**52 boundary behaves exactly as its derived totals dictate', () => {
  const chargeFits = referenceInvoice(2 ** 52, 9999);
  const chargeOverflows = referenceInvoice(2 ** 52, 10000);
  const refundFits = referenceInvoice(-(2 ** 52), 9999);
  const refundOverflows = referenceInvoice(-(2 ** 52), 10000);

  assert.ok(chargeFits.withinBounds);
  assert.equal(chargeFits.expected, Number(chargeFits.total));
  assert.ok(refundFits.withinBounds);
  assert.equal(refundFits.expected, Number(refundFits.total));

  assert.equal(chargeOverflows.total, 2n ** 53n);
  assert.equal(chargeOverflows.total, MAX_SAFE_BIG + 1n);
  assert.ok(!chargeOverflows.withinBounds);
  assert.equal(refundOverflows.total, -(2n ** 53n));
  assert.equal(refundOverflows.total, -(MAX_SAFE_BIG + 1n));
  assert.ok(!refundOverflows.withinBounds);

  for (const [label, invoiceCentsFn] of IMPLEMENTATIONS) {
    const charge = invoiceCentsFn(2 ** 52, 9999);
    assert.ok(charge !== null, `${label}(2**52, 9999) must stay within the safe bounds`);
    assert.equal(charge, chargeFits.expected);

    const refund = invoiceCentsFn(-(2 ** 52), 9999);
    assert.ok(refund !== null, `${label}(-(2**52), 9999) must stay within the safe bounds`);
    assert.equal(refund, refundFits.expected);

    assert.equal(invoiceCentsFn(2 ** 52, 10000), null);
    assert.equal(invoiceCentsFn(-(2 ** 52), 10000), null);
  }
});

test('totals beyond the safe bounds return null, classified by exact comparison', () => {
  const centsValues = [MAX_SAFE, MAX_SAFE - 1, -MAX_SAFE, -(MAX_SAFE - 1), 2 ** 52, -(2 ** 52)];
  const rates = [1, 3333, 5000, 7500, 9999, 10000];
  let overflowCount = 0;
  let safeCount = 0;

  for (const cents of centsValues) {
    for (const basisPoints of rates) {
      const ref = referenceInvoice(cents, basisPoints);
      assert.ok(ref.valid);
      if (ref.withinBounds) {
        safeCount += 1;
        assert.ok(Number.isSafeInteger(ref.expected));
      } else {
        overflowCount += 1;
        assert.ok(ref.total > MAX_SAFE_BIG || ref.total < -MAX_SAFE_BIG);
      }
      assertMatchesReference(cents, basisPoints);
    }
  }

  assert.ok(overflowCount > 0, 'the vector set must contain overflowing totals');
  assert.ok(safeCount > 0, 'the vector set must contain safe totals');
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
    assert.equal(referenceInvoice(cents, basisPoints).valid, false);
    for (const [label, invoiceCentsFn] of IMPLEMENTATIONS) {
      const actual = invoiceCentsFn(cents, basisPoints);
      assert.ok(
        actual === null,
        `${label}(${String(cents)}, ${String(basisPoints)}) should be null, got ${actual}`,
      );
    }
  }
});

test('sweep of signed cents matches the independent reference', () => {
  const rates = [0, 1, 2, 3, 7, 333, 1666, 1667, 2500, 3333, 4999, 5000, 5001, 6250, 7500, 9999, 10000];
  for (let cents = -40; cents <= 40; cents += 1) {
    for (const basisPoints of rates) {
      assertMatchesReference(cents, basisPoints);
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
      assertMatchesReference(cents, basisPoints);
    }
  }
});
