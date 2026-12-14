import assert from 'node:assert/strict';
import test from 'node:test';

import { add, invoiceCents, taxCents } from '../src/math.mjs';
import { invoiceCents as billingInvoiceCents } from '../src/billing.mjs';

const SCALE = 10000n;
const MAX_BASIS_POINTS = 10000;
const SAFE_MAX = BigInt(Number.MAX_SAFE_INTEGER);
const SAFE_MIN = -SAFE_MAX;

// Independent exact reference, deliberately structured differently from the
// production module. It never calls the implementation.
//
// The absolute scaled product is compared with its two adjacent multiples of
// 10000 using exact distances; an exact tie takes the even quotient. The sign
// is restored afterwards and the exact total is classified against the
// inclusive safe bounds at runtime, so the safe/overflow category is never
// inferred from the magnitude of the input.
function isSafeIntegerValue(value) {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function referenceTotal(cents, basisPoints) {
  if (!isSafeIntegerValue(cents) || !isSafeIntegerValue(basisPoints)) return null;
  if (basisPoints < 0 || basisPoints > MAX_BASIS_POINTS) return null;

  const negative = cents < 0;
  const magnitude = negative ? -cents : cents;
  const scaled = BigInt(magnitude) * BigInt(basisPoints);

  const lowerMultiple = (scaled / SCALE) * SCALE;
  const upperMultiple = lowerMultiple + SCALE;
  const distanceDown = scaled - lowerMultiple;
  const distanceUp = upperMultiple - scaled;

  let chosenMultiple;
  if (distanceDown < distanceUp) {
    chosenMultiple = lowerMultiple;
  } else if (distanceUp < distanceDown) {
    chosenMultiple = upperMultiple;
  } else {
    const lowerQuotient = lowerMultiple / SCALE;
    chosenMultiple = lowerQuotient % 2n === 0n ? lowerMultiple : upperMultiple;
  }

  const taxMagnitude = chosenMultiple / SCALE;
  const tax = negative ? -taxMagnitude : taxMagnitude;
  return BigInt(cents) + tax;
}

function referenceInvoiceCents(cents, basisPoints) {
  const total = referenceTotal(cents, basisPoints);
  if (total === null) return null;
  if (total > SAFE_MAX || total < SAFE_MIN) return null;
  if (total === 0n) return 0;
  return Number(total);
}

function describe(value) {
  if (Object.is(value, -0)) return '-0';
  if (typeof value === 'bigint') return `${value}n`;
  return String(value);
}

function assertInvoice(actual, expected, label) {
  if (expected === null) {
    assert.strictEqual(actual, null, `${label}: expected null, received ${describe(actual)}`);
    return;
  }
  assert.ok(
    Object.is(actual, expected),
    `${label}: expected ${describe(expected)}, received ${describe(actual)}`,
  );
}

test('public interface re-exports the billing invoice implementation', () => {
  assert.equal(typeof invoiceCents, 'function');
  assert.strictEqual(invoiceCents, billingInvoiceCents);
});

test('existing exports keep working', () => {
  assert.equal(add(2, 3), 5);
  assert.equal(add(-3, 2), -1);
  assert.ok(Object.is(taxCents(1, 5000), 0));
  assert.equal(taxCents(3, 5000), 2);
  assert.equal(taxCents(-3, 5000), -2);
  assert.strictEqual(taxCents(1.5, 5000), null);
});

test('half ties at 5000 basis points round to even for charges and refunds', () => {
  const charges = [[1, 1], [3, 5], [5, 7], [7, 11], [9, 13], [11, 17]];
  for (const [cents, expected] of charges) {
    assertInvoice(invoiceCents(cents, 5000), expected, `charge ${cents}`);
    assertInvoice(
      invoiceCents(cents, 5000),
      referenceInvoiceCents(cents, 5000),
      `charge ${cents} reference`,
    );
  }

  const refunds = [[-1, -1], [-3, -5], [-5, -7], [-7, -11], [-9, -13], [-11, -17]];
  for (const [cents, expected] of refunds) {
    assertInvoice(invoiceCents(cents, 5000), expected, `refund ${cents}`);
    assertInvoice(
      invoiceCents(cents, 5000),
      referenceInvoiceCents(cents, 5000),
      `refund ${cents} reference`,
    );
  }
});

test('half ties at other rates round to even in both directions', () => {
  const cases = [
    [2, 2500, 2],
    [6, 2500, 8],
    [10, 2500, 12],
    [14, 2500, 18],
    [4, 1250, 4],
    [12, 1250, 14],
    [-2, 2500, -2],
    [-6, 2500, -8],
    [-10, 2500, -12],
    [-14, 2500, -18],
    [-4, 1250, -4],
    [-12, 1250, -14],
  ];

  for (const [cents, rate, expected] of cases) {
    assertInvoice(invoiceCents(cents, rate), expected, `cents ${cents} rate ${rate}`);
    assertInvoice(
      invoiceCents(cents, rate),
      referenceInvoiceCents(cents, rate),
      `cents ${cents} rate ${rate} reference`,
    );
  }
});

test('tiny refunds are rounded exactly', () => {
  const cases = [
    [-1, 1, -1],
    [-1, 4999, -1],
    [-1, 5000, -1],
    [-1, 5001, -2],
    [-1, 9999, -2],
    [-1, 10000, -2],
    [-2, 2500, -2],
    [-2, 2501, -3],
    [-3, 1666, -3],
    [-3, 1667, -4],
  ];

  for (const [cents, rate, expected] of cases) {
    assertInvoice(invoiceCents(cents, rate), expected, `refund ${cents} rate ${rate}`);
    assertInvoice(
      invoiceCents(cents, rate),
      referenceInvoiceCents(cents, rate),
      `refund ${cents} rate ${rate} reference`,
    );
  }
});

test('a zero rate returns the unchanged cents', () => {
  assertInvoice(invoiceCents(12345, 0), 12345, 'charge at rate 0');
  assertInvoice(invoiceCents(-12345, 0), -12345, 'refund at rate 0');
  assert.ok(Object.is(invoiceCents(0, 0), 0), 'zero cents at rate 0');
  assert.ok(Object.is(invoiceCents(-0, 0), 0), 'negative zero cents at rate 0');
});

test('negative zero input is accepted and normalised to positive zero', () => {
  for (const rate of [0, 1, 5000, 9999, 10000]) {
    const actual = invoiceCents(-0, rate);
    assert.ok(Object.is(actual, 0), `rate ${rate}: expected +0, received ${describe(actual)}`);
    assert.ok(!Object.is(actual, -0), `rate ${rate}: result must not be negative zero`);
    assertInvoice(actual, referenceInvoiceCents(-0, rate), `negative zero at rate ${rate}`);
  }
});

test('invalid input returns null', () => {
  const invalidCents = [
    NaN, Infinity, -Infinity, 0.5, -0.5, 1.5, '100', '', null, undefined, {}, [], true, 10n,
    Number.MAX_SAFE_INTEGER + 1, -(Number.MAX_SAFE_INTEGER + 1), 2 ** 53, -(2 ** 53),
  ];
  for (const value of invalidCents) {
    assert.strictEqual(
      invoiceCents(value, 5000),
      null,
      `cents ${describe(value)} must be rejected`,
    );
  }

  const invalidRates = [
    -1, -0.5, 10001, 10000.5, NaN, Infinity, -Infinity, '5000', null, undefined, {}, [],
    false, 5000n, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER,
  ];
  for (const rate of invalidRates) {
    assert.strictEqual(invoiceCents(100, rate), null, `rate ${describe(rate)} must be rejected`);
  }

  assert.strictEqual(invoiceCents(), null);
  assert.strictEqual(invoiceCents(100), null);
});

test('largest safe integers and 2**52 match the exact reference at 9999 and 10000', () => {
  assert.ok(
    BigInt(2 ** 52) * 9999n > SAFE_MAX,
    'the intermediate product must exceed the safe integer range',
  );

  for (const magnitude of [2 ** 52, Number.MAX_SAFE_INTEGER]) {
    for (const sign of [1, -1]) {
      const cents = sign * magnitude;
      for (const rate of [9999, 10000]) {
        const label = `cents ${cents} rate ${rate}`;
        const total = referenceTotal(cents, rate);
        const expected = referenceInvoiceCents(cents, rate);
        const actual = invoiceCents(cents, rate);

        assert.notStrictEqual(total, null, `${label}: reference must yield an exact total`);
        assertInvoice(actual, expected, label);

        const withinBounds = total <= SAFE_MAX && total >= SAFE_MIN;
        assert.equal(
          withinBounds,
          expected !== null,
          `${label}: the category must follow the exact total`,
        );

        if (withinBounds) {
          assert.ok(Number.isSafeInteger(actual), `${label}: result must be a safe integer`);
          assert.ok(
            Object.is(actual, Number(total)),
            `${label}: result must equal the exact total`,
          );
          assert.ok(
            Math.abs(actual) > Math.abs(cents),
            `${label}: a positive rate must add tax`,
          );
        } else {
          assert.strictEqual(actual, null, `${label}: an unsafe exact total must yield null`);
        }
      }
    }
  }
});

test('a full rate doubles the exact cents, which overflows for both signs of 2**52', () => {
  for (const sign of [1, -1]) {
    const cents = sign * (2 ** 52);
    const doubled = BigInt(cents) * 2n;

    assert.equal(referenceTotal(cents, 10000), doubled, `cents ${cents}: exact total at rate 10000`);
    assert.ok(
      doubled > SAFE_MAX || doubled < SAFE_MIN,
      `cents ${cents}: the exact total must lie outside the safe bounds`,
    );
    assert.strictEqual(invoiceCents(cents, 10000), null, `cents ${cents} rate 10000`);
  }
});

test('2**52 at 9999 basis points still fits and is returned exactly in both directions', () => {
  for (const sign of [1, -1]) {
    const cents = sign * (2 ** 52);
    const label = `cents ${cents} rate 9999`;
    const total = referenceTotal(cents, 9999);

    assert.ok(total <= SAFE_MAX && total >= SAFE_MIN, `${label}: the exact total must fit`);

    const actual = invoiceCents(cents, 9999);
    assert.ok(Number.isSafeInteger(actual), `${label}: result must be a safe integer`);
    assert.ok(Object.is(actual, Number(total)), `${label}: result must equal the exact total`);
    assert.ok(
      Math.abs(actual) < 2 * Math.abs(cents),
      `${label}: the total must stay below twice the cents`,
    );
  }
});

test('the safe bounds are inclusive and classified from the exact sum', () => {
  assert.equal(referenceTotal(Number.MAX_SAFE_INTEGER, 0), SAFE_MAX);
  assert.equal(referenceTotal(-Number.MAX_SAFE_INTEGER, 0), SAFE_MIN);

  assert.ok(
    Object.is(invoiceCents(Number.MAX_SAFE_INTEGER, 0), Number.MAX_SAFE_INTEGER),
    'an exact total equal to the upper bound must be returned',
  );
  assert.ok(
    Object.is(invoiceCents(-Number.MAX_SAFE_INTEGER, 0), -Number.MAX_SAFE_INTEGER),
    'an exact total equal to the lower bound must be returned',
  );

  for (const rate of [1, 5000, 9999, 10000]) {
    const upper = referenceTotal(Number.MAX_SAFE_INTEGER, rate);
    assert.ok(upper > SAFE_MAX, `rate ${rate}: the upper exact total must overflow`);
    assert.strictEqual(invoiceCents(Number.MAX_SAFE_INTEGER, rate), null, `upper at rate ${rate}`);

    const lower = referenceTotal(-Number.MAX_SAFE_INTEGER, rate);
    assert.ok(lower < SAFE_MIN, `rate ${rate}: the lower exact total must overflow`);
    assert.strictEqual(invoiceCents(-Number.MAX_SAFE_INTEGER, rate), null, `lower at rate ${rate}`);
  }
});

test('small values across many rates agree with the exact reference', () => {
  const centsSamples = [
    0, -0, 1, 2, 3, 5, 7, 11, 99, 100, 101, 12345,
    -1, -2, -3, -5, -7, -11, -99, -100, -101, -12345,
  ];
  const rates = [0, 1, 3, 1250, 2500, 3333, 4999, 5000, 5001, 7500, 9999, 10000];

  for (const cents of centsSamples) {
    for (const rate of rates) {
      assertInvoice(
        invoiceCents(cents, rate),
        referenceInvoiceCents(cents, rate),
        `cents ${describe(cents)} rate ${rate}`,
      );
    }
  }
});
