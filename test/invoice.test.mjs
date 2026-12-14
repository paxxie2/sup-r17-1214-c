import assert from 'node:assert/strict';
import test from 'node:test';

import * as billing from '../src/billing.mjs';
import * as math from '../src/math.mjs';

const SCALE = 10000n;
const MAX_BASIS_POINTS = 10000;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_SAFE_BIG = BigInt(MAX_SAFE);
const MIN_SAFE_BIG = -MAX_SAFE_BIG;

/**
 * Independent exact reference, re-derived here so that it shares no code with
 * the production implementation.
 *
 * The scaled product is computed with BigInt only. The absolute product is
 * rounded by comparing its exact distances to the two adjacent multiples of
 * 10000; an exact tie takes the even quotient. The sign is restored, zero is
 * normalised to positive zero, and the exact total (cents + tax) is classified
 * against the inclusive safe bounds at runtime.
 */
function isValidInput(cents, basisPoints) {
  return (
    Number.isSafeInteger(cents) &&
    Number.isSafeInteger(basisPoints) &&
    basisPoints >= 0 &&
    basisPoints <= MAX_BASIS_POINTS
  );
}

function referenceTaxBig(centsBig, basisPointsBig) {
  const product = centsBig * basisPointsBig;
  const negative = product < 0n;
  const magnitude = negative ? -product : product;
  const lowerMultiple = (magnitude / SCALE) * SCALE;
  const upperMultiple = lowerMultiple + SCALE;
  const distanceDown = magnitude - lowerMultiple;
  const distanceUp = upperMultiple - magnitude;

  let rounded = lowerMultiple;
  if (distanceUp < distanceDown) {
    rounded = upperMultiple;
  } else if (distanceUp === distanceDown && (lowerMultiple / SCALE) % 2n === 1n) {
    rounded = upperMultiple;
  }

  const quotient = rounded / SCALE;
  return negative ? -quotient : quotient;
}

function exactTotalBig(cents, basisPoints) {
  const centsBig = BigInt(cents);
  return centsBig + referenceTaxBig(centsBig, BigInt(basisPoints));
}

function classifyTotal(totalBig) {
  if (totalBig > MAX_SAFE_BIG || totalBig < MIN_SAFE_BIG) {
    return 'overflow';
  }
  return 'safe';
}

function referenceInvoiceCents(cents, basisPoints) {
  if (!isValidInput(cents, basisPoints)) {
    return null;
  }
  const total = exactTotalBig(cents, basisPoints);
  if (classifyTotal(total) === 'overflow') {
    return null;
  }
  return total === 0n ? 0 : Number(total);
}

function describe(value) {
  if (Object.is(value, -0)) {
    return '-0';
  }
  if (typeof value === 'number') {
    return String(value);
  }
  if (typeof value === 'bigint') {
    return `${value}n`;
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  return `${typeof value} ${String(value)}`;
}

/** Exact comparison: Object.is distinguishes +0 from -0 and null from numbers. */
function expectSame(actual, expected, label) {
  if (Object.is(actual, expected)) {
    return;
  }
  const expectedText = expected === null ? 'null' : describe(expected);
  const actualText = actual === null ? 'null' : describe(actual);
  assert.fail(`${label}: expected ${expectedText}, got ${actualText}`);
}

function invoice(cents, basisPoints) {
  return math.invoiceCents(cents, basisPoints);
}

/** Compare one vector against the reference and re-assert the invariants. */
function check(cents, basisPoints) {
  const label = `invoiceCents(${describe(cents)}, ${describe(basisPoints)})`;
  const actual = invoice(cents, basisPoints);
  expectSame(actual, referenceInvoiceCents(cents, basisPoints), label);
  if (actual !== null) {
    assert.ok(Number.isSafeInteger(actual), `${label} must be a safe integer`);
    assert.ok(!Object.is(actual, -0), `${label} must never be -0`);
  }
  return actual;
}

test('src/math.mjs re-exports the identical billing functions and keeps prior exports', () => {
  assert.equal(typeof math.invoiceCents, 'function', 'src/math.mjs must export invoiceCents');
  assert.equal(typeof billing.invoiceCents, 'function', 'src/billing.mjs must export invoiceCents');
  assert.ok(
    Object.is(math.invoiceCents, billing.invoiceCents),
    'math and billing must export the same invoiceCents function object',
  );

  assert.equal(typeof math.taxCents, 'function', 'src/math.mjs must still export taxCents');
  assert.equal(typeof billing.taxCents, 'function', 'src/billing.mjs must still export taxCents');
  assert.ok(
    Object.is(math.taxCents, billing.taxCents),
    'math and billing must export the same taxCents function object',
  );

  assert.equal(typeof math.add, 'function', 'the previous add export must stay');
  assert.equal(math.add(2, 3), 5);
  assert.equal(math.add(-3, 2), -1);

  assert.equal('invoiceLines' in math, false, 'invoiceLines is out of scope');
  assert.equal('invoiceLines' in billing, false, 'invoiceLines is out of scope');
});

test('half ties at rate 5000 resolve to the even cent in both directions', () => {
  // Tax components are hand-derived from the half-to-even rule; the invoice
  // totals are cents + tax and are also confirmed by the BigInt reference.
  const ties = [
    { cents: 1, basisPoints: 5000, tax: 0, total: 1 },
    { cents: 3, basisPoints: 5000, tax: 2, total: 5 },
    { cents: -1, basisPoints: 5000, tax: 0, total: -1 },
    { cents: -3, basisPoints: 5000, tax: -2, total: -5 },
  ];

  for (const { cents, basisPoints, tax, total } of ties) {
    const label = `invoiceCents(${cents}, ${basisPoints})`;
    assert.ok(
      Object.is(math.taxCents(cents, basisPoints), tax),
      `${label}: the tax component must be ${tax}`,
    );
    assert.equal(
      exactTotalBig(cents, basisPoints),
      BigInt(cents) + BigInt(tax),
      `${label}: the reference total must be cents + tax`,
    );
    const actual = check(cents, basisPoints);
    assert.equal(actual, total, label);
  }

  for (const cents of [5, 7, 9, 11, -5, -7, -9, -11]) {
    check(cents, 5000);
  }
});

test('refunds mirror charges, except that a zero total stays positive zero', () => {
  const centsValues = [
    1,
    2,
    3,
    5,
    7,
    11,
    4999,
    5001,
    9999,
    10001,
    123456789,
    2 ** 40,
    2 ** 52,
    MAX_SAFE,
  ];
  const rateValues = [0, 1, 2500, 3333, 5000, 7500, 9999, 10000];

  for (const cents of centsValues) {
    for (const basisPoints of rateValues) {
      const charge = check(cents, basisPoints);
      const refund = check(-cents, basisPoints);
      const label = `invoiceCents(${cents}, ${basisPoints}) and its refund`;
      if (charge === null) {
        assert.equal(refund, null, `${label}: an overflowing charge must mirror to null`);
      } else if (charge === 0) {
        assert.ok(Object.is(refund, 0), `${label}: a zero refund must be +0`);
      } else {
        assert.equal(refund, -charge, `${label}: the refund must mirror the charge`);
      }
    }
  }
});

test('tiny refunds keep their exact total', () => {
  const vectors = [
    { cents: -1, basisPoints: 1, tax: 0, total: -1 },
    { cents: -1, basisPoints: 2500, tax: 0, total: -1 },
    { cents: -1, basisPoints: 5000, tax: 0, total: -1 },
    { cents: -1, basisPoints: 9999, tax: -1, total: -2 },
    { cents: -1, basisPoints: 10000, tax: -1, total: -2 },
    { cents: -2, basisPoints: 1, tax: 0, total: -2 },
    { cents: -4999, basisPoints: 1, tax: 0, total: -4999 },
    { cents: -5001, basisPoints: 1, tax: -1, total: -5002 },
    { cents: -9999, basisPoints: 1, tax: -1, total: -10000 },
  ];

  for (const { cents, basisPoints, tax, total } of vectors) {
    const label = `invoiceCents(${cents}, ${basisPoints})`;
    assert.ok(
      Object.is(math.taxCents(cents, basisPoints), tax),
      `${label}: the tax component must be ${tax}`,
    );
    const actual = check(cents, basisPoints);
    assert.equal(actual, total, label);
    if (actual !== 0) {
      assert.ok(actual < 0, `${label} must stay negative`);
    }
  }
});

test('a zero rate leaves the cents untouched and keeps zero positive', () => {
  const centsValues = [0, -0, 1, -1, 12345, -12345, 2 ** 52, -(2 ** 52), MAX_SAFE, -MAX_SAFE];

  for (const cents of centsValues) {
    const label = `invoiceCents(${describe(cents)}, 0)`;
    const actual = check(cents, 0);
    const expected = Object.is(cents, -0) ? 0 : cents;
    assert.ok(Object.is(actual, expected), `${label} must be ${describe(expected)}`);
    assert.ok(!Object.is(actual, -0), `${label} must not be -0`);
  }

  assert.ok(Object.is(invoice(5, -0), 5), 'a negative zero rate is the rate 0');
  assert.ok(Object.is(invoice(-0, -0), 0), 'negative zero cents at a negative zero rate is +0');
});

test('negative zero cents is valid input and the total is positive zero', () => {
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    const label = `invoiceCents(-0, ${basisPoints})`;
    const actual = check(-0, basisPoints);
    assert.ok(Object.is(actual, 0), `${label} must be +0, got ${describe(actual)}`);
    assert.equal(Object.is(actual, -0), false, `${label} must not be -0`);
    assert.equal(referenceInvoiceCents(-0, basisPoints), 0, `${label}: reference guard`);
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
    const label = `invoiceCents(${describe(cents)}, 5000)`;
    assert.equal(invoice(cents, 5000), null, `${label} must be null`);
    assert.equal(referenceInvoiceCents(cents, 5000), null, `${label}: reference guard`);
  }

  for (const basisPoints of invalidRates) {
    const label = `invoiceCents(100, ${describe(basisPoints)})`;
    assert.equal(invoice(100, basisPoints), null, `${label} must be null`);
    assert.equal(referenceInvoiceCents(100, basisPoints), null, `${label}: reference guard`);
  }

  assert.equal(invoice(), null, 'missing arguments must be null');
  assert.equal(invoice(100), null, 'a missing rate must be null');
});

test('2**52 and MAX_SAFE_INTEGER at rates 9999 and 10000 in both directions', () => {
  const magnitudes = [2 ** 52, MAX_SAFE];
  const rates = [9999, 10000];

  for (const magnitude of magnitudes) {
    for (const sign of [1, -1]) {
      for (const basisPoints of rates) {
        const cents = sign * magnitude;
        const label = `invoiceCents(${cents}, ${basisPoints})`;
        const total = exactTotalBig(cents, basisPoints);
        const category = classifyTotal(total);
        const actual = check(cents, basisPoints);

        if (category === 'overflow') {
          assert.equal(actual, null, `${label}: the exact total leaves the safe range`);
        } else {
          assert.ok(Number.isSafeInteger(actual), `${label} must be a safe integer`);
          assert.equal(BigInt(actual), total, `${label} must equal the exact total`);
          assert.equal(Math.sign(actual), Math.sign(cents), `${label} must follow the cents sign`);
        }
      }
    }
  }

  // At the full rate the tax equals the cents, so the exact total doubles them.
  assert.equal(exactTotalBig(2 ** 52, 10000), 2n ** 53n);
  assert.equal(exactTotalBig(-(2 ** 52), 10000), -(2n ** 53n));
  assert.ok(exactTotalBig(2 ** 52, 10000) > MAX_SAFE_BIG, 'the +2**52 total at 10000 overflows');
  assert.ok(exactTotalBig(-(2 ** 52), 10000) < MIN_SAFE_BIG, 'the -2**52 total at 10000 overflows');

  // At 9999 the exact total of 2**52 still fits in both directions.
  assert.ok(exactTotalBig(2 ** 52, 9999) <= MAX_SAFE_BIG, 'the +2**52 total at 9999 fits');
  assert.ok(exactTotalBig(-(2 ** 52), 9999) >= MIN_SAFE_BIG, 'the -2**52 total at 9999 fits');

  // The scaled products really leave the safe integer range, so the
  // implementation cannot use double precision for the intermediate step.
  assert.ok(BigInt(2 ** 52) * 10000n > MAX_SAFE_BIG);
  assert.ok(BigInt(2 ** 52) * 9999n > MAX_SAFE_BIG);
  assert.ok(MAX_SAFE_BIG * 10000n > MAX_SAFE_BIG);
  assert.ok(MAX_SAFE_BIG * 9999n > MAX_SAFE_BIG);
});

test('the safe bound is inclusive and totals beyond it return null', () => {
  // A rate of 0 makes the exact total equal to the cents, so the bound itself
  // is reachable and must be returned rather than rejected.
  assert.equal(exactTotalBig(MAX_SAFE, 0), MAX_SAFE_BIG);
  assert.equal(classifyTotal(exactTotalBig(MAX_SAFE, 0)), 'safe');
  assert.ok(Object.is(invoice(MAX_SAFE, 0), MAX_SAFE), 'the inclusive upper bound must be returned');

  assert.equal(exactTotalBig(-MAX_SAFE, 0), MIN_SAFE_BIG);
  assert.equal(classifyTotal(exactTotalBig(-MAX_SAFE, 0)), 'safe');
  assert.ok(Object.is(invoice(-MAX_SAFE, 0), -MAX_SAFE), 'the inclusive lower bound must be returned');

  // One cent of tax is enough to push the exact total past the bound.
  const above = exactTotalBig(MAX_SAFE, 1);
  assert.ok(above > MAX_SAFE_BIG);
  assert.equal(classifyTotal(above), 'overflow');
  assert.equal(invoice(MAX_SAFE, 1), null, 'a total above the bound must be null');

  const below = exactTotalBig(-MAX_SAFE, 1);
  assert.ok(below < MIN_SAFE_BIG);
  assert.equal(classifyTotal(below), 'overflow');
  assert.equal(invoice(-MAX_SAFE, 1), null, 'a total below the bound must be null');

  // The full rate doubles the cents, which always leaves the safe range here.
  assert.equal(exactTotalBig(MAX_SAFE, 10000), 2n * MAX_SAFE_BIG);
  assert.equal(invoice(MAX_SAFE, 10000), null);
  assert.equal(exactTotalBig(-MAX_SAFE, 10000), 2n * MIN_SAFE_BIG);
  assert.equal(invoice(-MAX_SAFE, 10000), null);
});

test('vectors around the safe boundary are classified from their exact totals', () => {
  const rateValues = [1, 2500, 5000, 9999, 10000];

  for (const basisPoints of rateValues) {
    const basisPointsBig = BigInt(basisPoints);
    for (const sign of [1n, -1n]) {
      const target = sign > 0n ? MAX_SAFE_BIG : MIN_SAFE_BIG;
      const estimate = (target * SCALE) / (SCALE + basisPointsBig);
      let safeSeen = 0;
      let overflowSeen = 0;
      let exactBoundary = null;

      for (let delta = -2000n; delta <= 2000n; delta += 1n) {
        const candidate = estimate + delta;
        if (candidate > MAX_SAFE_BIG || candidate < MIN_SAFE_BIG) {
          continue;
        }
        const cents = Number(candidate);
        const label = `invoiceCents(${cents}, ${basisPoints})`;
        const total = exactTotalBig(cents, basisPoints);
        const category = classifyTotal(total);
        const actual = check(cents, basisPoints);

        if (category === 'overflow') {
          overflowSeen += 1;
          assert.equal(actual, null, `${label} must be null when the exact total overflows`);
        } else {
          safeSeen += 1;
          assert.equal(actual, Number(total), `${label} must equal the exact total`);
          if (total === target) {
            exactBoundary = cents;
          }
        }
      }

      const where = `rate ${basisPoints}, sign ${sign}`;
      assert.ok(safeSeen > 0, `${where}: expected safe vectors near the boundary`);
      assert.ok(overflowSeen > 0, `${where}: expected overflow vectors near the boundary`);

      if (basisPoints === 5000) {
        assert.notEqual(exactBoundary, null, `${where}: expected an exact safe-boundary vector`);
        assert.equal(
          invoice(exactBoundary, 5000),
          sign > 0n ? MAX_SAFE : -MAX_SAFE,
          `${where}: an exact bound total must be returned, not null`,
        );
      }
    }
  }
});

test('small charges and refunds match the exact reference at every rate', () => {
  for (let cents = -8; cents <= 8; cents += 1) {
    for (let basisPoints = 0; basisPoints <= MAX_BASIS_POINTS; basisPoints += 1) {
      check(cents, basisPoints);
    }
  }
});
