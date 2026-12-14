import assert from 'node:assert/strict';
import test from 'node:test';

import { add, taxCents } from '../src/math.mjs';
import { taxCents as billingTaxCents } from '../src/billing.mjs';

const SCALE = 10000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

// Independent exact reference. It compares the exact distances from the
// absolute scaled product to its two adjacent multiples of 10000 and picks the
// even quotient on an exact tie, then restores the sign and normalises zero.
// It is intentionally structured differently from the production module.
function referenceTaxCents(cents, basisPoints) {
  const negative = cents < 0;
  const magnitude = BigInt(negative ? -cents : cents);
  const scaled = magnitude * BigInt(basisPoints);

  const lowerMultiple = (scaled / SCALE) * SCALE;
  const upperMultiple = lowerMultiple + SCALE;
  const distanceDown = scaled - lowerMultiple;
  const distanceUp = upperMultiple - scaled;

  let chosen;
  if (distanceDown < distanceUp) {
    chosen = lowerMultiple;
  } else if (distanceUp < distanceDown) {
    chosen = upperMultiple;
  } else {
    const lowerQuotient = lowerMultiple / SCALE;
    chosen = lowerQuotient % 2n === 0n ? lowerMultiple : upperMultiple;
  }

  const quotient = chosen / SCALE;
  if (quotient === 0n) return 0;
  const result = Number(quotient);
  return negative ? -result : result;
}

function describe(value) {
  if (Object.is(value, -0)) return '-0';
  if (typeof value === 'bigint') return `${value}n`;
  return String(value);
}

function assertTax(actual, expected, label) {
  assert.ok(
    Object.is(actual, expected),
    `${label}: expected ${describe(expected)}, received ${describe(actual)}`,
  );
}

test('public interface re-exports the billing implementation', () => {
  assert.equal(typeof taxCents, 'function');
  assert.strictEqual(taxCents, billingTaxCents);
  assert.equal(add(2, 3), 5);
  assert.equal(add(-3, 2), -1);
});

test('exact half ties at 5000 basis points round to the even integer', () => {
  const charges = [[1, 0], [3, 2], [5, 2], [7, 4], [9, 4], [11, 6]];
  for (const [cents, expected] of charges) {
    assertTax(taxCents(cents, 5000), expected, `charge ${cents}`);
    assertTax(taxCents(cents, 5000), referenceTaxCents(cents, 5000), `charge ${cents} reference`);
  }

  const refunds = [[-1, 0], [-3, -2], [-5, -2], [-7, -4], [-9, -4], [-11, -6]];
  for (const [cents, expected] of refunds) {
    assertTax(taxCents(cents, 5000), expected, `refund ${cents}`);
    assertTax(taxCents(cents, 5000), referenceTaxCents(cents, 5000), `refund ${cents} reference`);
  }
});

test('exact half ties at other rates round to even in both directions', () => {
  const cases = [
    [2, 2500, 0],
    [6, 2500, 2],
    [10, 2500, 2],
    [14, 2500, 4],
    [4, 1250, 0],
    [12, 1250, 2],
    [-2, 2500, 0],
    [-6, 2500, -2],
    [-10, 2500, -2],
    [-14, 2500, -4],
    [-4, 1250, 0],
    [-12, 1250, -2],
  ];

  for (const [cents, rate, expected] of cases) {
    assertTax(taxCents(cents, rate), expected, `cents ${cents} rate ${rate}`);
    assertTax(
      taxCents(cents, rate),
      referenceTaxCents(cents, rate),
      `cents ${cents} rate ${rate} reference`,
    );
  }
});

test('tiny refunds are rounded exactly', () => {
  const cases = [
    [-1, 1, 0],
    [-1, 4999, 0],
    [-1, 5000, 0],
    [-1, 5001, -1],
    [-1, 9999, -1],
    [-1, 10000, -1],
    [-2, 2500, 0],
    [-2, 2501, -1],
    [-3, 1666, 0],
    [-3, 1667, -1],
  ];

  for (const [cents, rate, expected] of cases) {
    assertTax(taxCents(cents, rate), expected, `refund ${cents} rate ${rate}`);
    assertTax(
      taxCents(cents, rate),
      referenceTaxCents(cents, rate),
      `refund ${cents} rate ${rate} reference`,
    );
  }
});

test('a zero rate yields positive zero for charges, refunds and negative zero', () => {
  assertTax(taxCents(12345, 0), 0, 'charge at rate 0');
  assertTax(taxCents(-12345, 0), 0, 'refund at rate 0');
  assertTax(taxCents(0, 0), 0, 'zero cents at rate 0');
  assertTax(taxCents(-0, 0), 0, 'negative zero cents at rate 0');
  assert.ok(!Object.is(taxCents(-12345, 0), -0), 'refund at rate 0 must not be negative zero');
});

test('negative zero input is accepted and normalised to positive zero', () => {
  for (const rate of [0, 1, 5000, 9999, 10000]) {
    const actual = taxCents(-0, rate);
    assert.ok(Object.is(actual, 0), `rate ${rate}: expected +0, received ${describe(actual)}`);
    assert.ok(!Object.is(actual, -0), `rate ${rate}: result must not be negative zero`);
    assertTax(actual, referenceTaxCents(-0, rate), `negative zero at rate ${rate} reference`);
  }
});

test('largest safe integers and 2**52 match the exact reference at 9999 and 10000', () => {
  assert.ok(
    BigInt(2 ** 52) * 9999n > BigInt(MAX_SAFE),
    'the intermediate product must exceed the safe integer range',
  );

  for (const magnitude of [MAX_SAFE, 2 ** 52]) {
    for (const sign of [1, -1]) {
      const cents = sign * magnitude;
      for (const rate of [9999, 10000]) {
        const expected = referenceTaxCents(cents, rate);
        const actual = taxCents(cents, rate);
        assertTax(actual, expected, `cents ${cents} rate ${rate}`);
        assert.ok(
          Number.isSafeInteger(actual),
          `cents ${cents} rate ${rate}: result must stay a safe integer`,
        );
        if (rate === 10000) {
          assertTax(actual, cents, `cents ${cents} rate 10000 identity`);
        } else {
          assert.ok(
            Math.abs(actual) < Math.abs(cents),
            `cents ${cents} rate ${rate}: result must be strictly smaller in magnitude`,
          );
        }
      }
    }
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
      assertTax(
        taxCents(cents, rate),
        referenceTaxCents(cents, rate),
        `cents ${describe(cents)} rate ${rate}`,
      );
    }
  }
});

test('invalid input returns null', () => {
  const invalidCents = [
    NaN, Infinity, -Infinity, 0.5, -0.5, 1.5, '100', '', null, undefined, {}, [], true, 10n,
    MAX_SAFE + 1, -(MAX_SAFE + 1), 2 ** 53, -(2 ** 53),
  ];
  for (const value of invalidCents) {
    assert.strictEqual(taxCents(value, 5000), null, `cents ${describe(value)} must be rejected`);
  }

  const invalidRates = [
    -1, -0.5, 10001, 10000.5, NaN, Infinity, -Infinity, '5000', null, undefined, {}, [],
    false, 5000n, MAX_SAFE, -MAX_SAFE,
  ];
  for (const rate of invalidRates) {
    assert.strictEqual(taxCents(100, rate), null, `rate ${describe(rate)} must be rejected`);
  }

  assert.strictEqual(taxCents(), null);
  assert.strictEqual(taxCents(100), null);
});
