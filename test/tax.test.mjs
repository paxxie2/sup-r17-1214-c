import assert from 'node:assert/strict';
import test from 'node:test';
import { taxCents } from '../src/math.mjs';

const MAX = Number.MAX_SAFE_INTEGER;
const MIN = -Number.MAX_SAFE_INTEGER;

const assertPositiveZero = (value, message) => {
  const actual = Object.is(value, -0) ? '-0' : String(value);
  assert.ok(Object.is(value, 0), `${message}: expected +0, received ${actual}`);
};

test('charges: half ties round to the even cent in both directions', () => {
  assert.equal(taxCents(1, 5000), 0); // 0.5 -> 0 (down to even)
  assert.equal(taxCents(3, 5000), 2); // 1.5 -> 2 (up to even)
  assert.equal(taxCents(5, 5000), 2); // 2.5 -> 2 (down to even)
  assert.equal(taxCents(7, 5000), 4); // 3.5 -> 4 (up to even)
});

test('refunds: half ties round to the even cent in both directions', () => {
  assertPositiveZero(taxCents(-1, 5000), 'taxCents(-1, 5000)'); // -0.5 -> +0
  assert.equal(taxCents(-3, 5000), -2); // -1.5 -> -2
  assert.equal(taxCents(-5, 5000), -2); // -2.5 -> -2
  assert.equal(taxCents(-7, 5000), -4); // -3.5 -> -4
});

test('values that are not exact ties round to the nearest cent', () => {
  assert.equal(taxCents(1, 5001), 1); // 0.5001
  assert.equal(taxCents(1, 4999), 0); // 0.4999
  assert.equal(taxCents(-1, 5001), -1); // -0.5001
  assertPositiveZero(taxCents(-1, 4999), 'taxCents(-1, 4999)'); // -0.4999
  assert.equal(taxCents(100, 1000), 10);
  assert.equal(taxCents(-100, 1000), -10);
});

test('tiny refunds collapse to positive zero', () => {
  assertPositiveZero(taxCents(-1, 1), 'taxCents(-1, 1)'); // -0.0001
  assertPositiveZero(taxCents(-1, 100), 'taxCents(-1, 100)'); // -0.01
  assertPositiveZero(taxCents(-1, 4999), 'taxCents(-1, 4999)'); // -0.4999
  assert.equal(taxCents(-1, 10000), -1); // full rate stays a refund
});

test('largest safe integer stays exact at rates 9999 and 10000', () => {
  assert.equal(taxCents(MAX, 9999), 9006298534815517);
  assert.equal(taxCents(MAX, 10000), MAX);
  assert.equal(taxCents(MIN, 9999), -9006298534815517);
  assert.equal(taxCents(MIN, 10000), MIN);
});

test('intermediate products beyond MAX_SAFE_INTEGER stay exact', () => {
  // MAX is odd, so MAX * 5000 / 10000 is the exact tie 4503599627370495.5,
  // which must round to the even neighbour even though the product overflows
  // the safe integer range.
  assert.equal(taxCents(MAX, 5000), 4503599627370496);
  assert.equal(taxCents(MIN, 5000), -4503599627370496);
  assert.equal(taxCents(MAX, 9999) * 10000 > MAX, true);
});

test('a zero rate yields positive zero for charges and refunds', () => {
  assertPositiveZero(taxCents(12345, 0), 'taxCents(12345, 0)');
  assertPositiveZero(taxCents(-12345, 0), 'taxCents(-12345, 0)');
  assertPositiveZero(taxCents(0, 0), 'taxCents(0, 0)');
  assertPositiveZero(taxCents(-0, 5000), 'taxCents(-0, 5000)');
});

test('results are plain numbers', () => {
  assert.equal(typeof taxCents(100, 1000), 'number');
  assert.equal(typeof taxCents(MAX, 9999), 'number');
});

test('invalid input returns null', () => {
  const invalid = [
    [NaN, 5000],
    [Infinity, 5000],
    [-Infinity, 5000],
    [1.5, 5000],
    ['100', 5000],
    [null, 5000],
    [undefined, 5000],
    [true, 5000],
    [{}, 5000],
    [[], 5000],
    [100n, 5000],
    [MAX + 1, 5000],
    [MIN - 1, 5000],
    [100, NaN],
    [100, Infinity],
    [100, -Infinity],
    [100, 1.5],
    [100, '5000'],
    [100, null],
    [100, undefined],
    [100, true],
    [100, -1],
    [100, 10001],
    [100, -0.5],
    [100, 10000.5]
  ];

  for (const [cents, basisPoints] of invalid) {
    assert.equal(
      taxCents(cents, basisPoints),
      null,
      `expected null for taxCents(${String(cents)}, ${String(basisPoints)})`
    );
  }

  assert.equal(taxCents(), null);
  assert.equal(taxCents(100), null);
});

test('rate bounds are inclusive', () => {
  assert.equal(taxCents(250, 0), 0);
  assert.equal(taxCents(250, 10000), 250);
});
