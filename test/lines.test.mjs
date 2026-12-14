import assert from 'node:assert/strict';
import test from 'node:test';
import { invoiceLines } from '../src/math.mjs';
import { invoiceLines as billingInvoiceLines } from '../src/billing.mjs';

const SCALE = 10000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_SAFE_BIG = BigInt(MAX_SAFE);

const IMPLEMENTATIONS = [
  ['math.invoiceLines', invoiceLines],
  ['billing.invoiceLines', billingInvoiceLines],
];

// Independent exact reference, sharing no code with src/. The tax is decided by
// comparing the exact distances of |cents| * basisPoints to its two adjacent
// multiples of 10000, taking the even quotient on a tie and restoring the sign
// afterwards. A line total is the untouched principal plus that tax, and the
// running prefix total is classified against the inclusive
// +/-Number.MAX_SAFE_INTEGER bounds by exact BigInt comparison.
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

function exactLineTotalBig(cents, basisPoints) {
  return BigInt(cents) + referenceTaxBig(cents, basisPoints);
}

function outOfBounds(value) {
  return value > MAX_SAFE_BIG || value < -MAX_SAFE_BIG;
}

function referenceLines(lines, basisPoints) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { valid: false, reason: 'invalid-array', index: -1, exactTotal: null, expected: null };
  }
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000) {
    return { valid: false, reason: 'invalid-rate', index: -1, exactTotal: null, expected: null };
  }
  for (let i = 0; i < lines.length; i += 1) {
    if (!Number.isSafeInteger(lines[i])) {
      return { valid: false, reason: 'invalid-line', index: i, exactTotal: null, expected: null };
    }
  }

  let running = 0n;
  for (let i = 0; i < lines.length; i += 1) {
    const lineTotal = exactLineTotalBig(lines[i], basisPoints);
    if (outOfBounds(lineTotal)) {
      return { valid: true, reason: 'unsafe-line', index: i, exactTotal: lineTotal, expected: null };
    }
    running += lineTotal;
    if (outOfBounds(running)) {
      return { valid: true, reason: 'unsafe-prefix', index: i, exactTotal: running, expected: null };
    }
  }

  return {
    valid: true,
    reason: 'ok',
    index: lines.length - 1,
    exactTotal: running,
    expected: running === 0n ? 0 : Number(running),
  };
}

function describeValue(value) {
  if (Array.isArray(value)) return `[${value.map(describeValue).join(', ')}]`;
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'string') return JSON.stringify(value);
  if (Object.is(value, -0)) return '-0';
  if (typeof value === 'object' && value !== null) return '[object]';
  return String(value);
}

function callOnce(fn, lines, basisPoints) {
  return fn(Array.isArray(lines) ? lines.slice() : lines, basisPoints);
}

function assertLinesValue(lines, basisPoints, expected) {
  const where = `invoiceLines(${describeValue(lines)}, ${describeValue(basisPoints)})`;
  for (const [label, fn] of IMPLEMENTATIONS) {
    const actual = callOnce(fn, lines, basisPoints);
    if (expected === 0) {
      assert.ok(Object.is(actual, 0), `${label} ${where} should be +0, got ${actual}`);
      assert.ok(!Object.is(actual, -0), `${label} ${where} must not be -0`);
    } else {
      assert.ok(Object.is(actual, expected), `${label} ${where} should be ${expected}, got ${actual}`);
    }
  }
}

function assertMatchesReference(lines, basisPoints) {
  const ref = referenceLines(lines, basisPoints);
  const where = `invoiceLines(${describeValue(lines)}, ${describeValue(basisPoints)})`;

  for (const [label, fn] of IMPLEMENTATIONS) {
    const actual = callOnce(fn, lines, basisPoints);

    if (ref.expected === null) {
      assert.ok(actual === null, `${label} ${where} should be null (${ref.reason}), got ${actual}`);
      continue;
    }

    if (ref.expected === 0) {
      assert.ok(Object.is(actual, 0), `${label} ${where} should be +0, got ${actual}`);
      assert.ok(!Object.is(actual, -0), `${label} ${where} must not be -0`);
      continue;
    }

    assert.ok(Object.is(actual, ref.expected), `${label} ${where} should be ${ref.expected}, got ${actual}`);
    assert.ok(Number.isSafeInteger(actual), `${label} ${where} must return a safe integer`);
  }

  return ref;
}

// The null/safe category must come from the exact totals, never from magnitudes.
function assertClassifiedByExactTotal(lines, basisPoints) {
  const ref = referenceLines(lines, basisPoints);
  const where = `invoiceLines(${describeValue(lines)}, ${describeValue(basisPoints)})`;

  if (ref.reason === 'ok') {
    assert.ok(!outOfBounds(ref.exactTotal), `${where}: an accepted total must stay inside the bounds`);
    assert.ok(Number.isSafeInteger(ref.expected), `${where}: an accepted total must be a safe integer`);
  } else if (ref.reason === 'unsafe-line' || ref.reason === 'unsafe-prefix') {
    assert.ok(outOfBounds(ref.exactTotal), `${where}: an overflow category must come from the exact comparison`);
    assert.equal(ref.expected, null, `${where}: an overflow must expect null`);
  } else {
    assert.equal(ref.valid, false, `${where}: the remaining categories are invalid input`);
    assert.equal(ref.expected, null, `${where}: invalid input must expect null`);
  }

  return ref;
}

test('math and billing expose the very same invoiceLines function', () => {
  assert.equal(typeof invoiceLines, 'function');
  assert.equal(typeof billingInvoiceLines, 'function');
  assert.ok(invoiceLines === billingInvoiceLines);
});

test('the reference reproduces the documented tie examples', () => {
  assert.equal(referenceTaxBig(1, 5000), 0n);
  assert.equal(referenceTaxBig(3, 5000), 2n);
  assert.equal(referenceTaxBig(-1, 5000), 0n);
  assert.equal(referenceTaxBig(-3, 5000), -2n);

  assert.equal(referenceLines([1], 5000).expected, 1);
  assert.equal(referenceLines([3], 5000).expected, 5);
  assert.equal(referenceLines([-1], 5000).expected, -1);
  assert.equal(referenceLines([-3], 5000).expected, -5);
  assert.equal(referenceLines([3, -3], 5000).expected, 0);
});

test('per-line half ties round the tax to even for charges and refunds', () => {
  const vectors = [
    [[1], 5000, 1],
    [[3], 5000, 5],
    [[5], 5000, 7],
    [[7], 5000, 11],
    [[9], 5000, 13],
    [[-1], 5000, -1],
    [[-3], 5000, -5],
    [[-5], 5000, -7],
    [[-7], 5000, -11],
    [[-9], 5000, -13],
    [[3, 5], 5000, 12],
    [[3, -3], 5000, 0],
    [[-3, 3], 5000, 0],
    [[1, -1], 5000, 0],
  ];
  for (const [lines, basisPoints, expected] of vectors) {
    assertLinesValue(lines, basisPoints, expected);
    assertMatchesReference(lines, basisPoints);
  }
});

test('per-line non-tie fractions round to the nearest cent in both directions', () => {
  const vectors = [
    [[2], 5000, 3],
    [[4], 5000, 6],
    [[-2], 5000, -3],
    [[-4], 5000, -6],
    [[1], 2500, 1],
    [[3], 2500, 4],
    [[-3], 2500, -4],
    [[1], 7500, 2],
    [[-1], 7500, -2],
    [[3], 1666, 3],
    [[3], 1667, 4],
    [[-3], 1666, -3],
    [[-3], 1667, -4],
    [[2, -4], 7500, -3],
  ];
  for (const [lines, basisPoints, expected] of vectors) {
    assertLinesValue(lines, basisPoints, expected);
    assertMatchesReference(lines, basisPoints);
  }
});

test('tiny refunds keep their principal when the tax collapses to zero', () => {
  const vectors = [
    [[-1], 1, -1],
    [[-1], 4999, -1],
    [[-1], 5000, -1],
    [[-2], 2500, -2],
    [[-3], 1666, -3],
    [[-5], 1, -5],
    [[-1], 0, -1],
    [[-1], 9999, -2],
    [[-3], 3333, -4],
    [[-1, -1], 5000, -2],
    [[-1, 1], 5000, 0],
  ];
  for (const [lines, basisPoints, expected] of vectors) {
    assertLinesValue(lines, basisPoints, expected);
    assertMatchesReference(lines, basisPoints);
  }
});

test('a zero rate is the identity and the safe bounds stay inclusive', () => {
  const vectors = [
    [[7, -7], 0],
    [[123], 0],
    [[-123], 0],
    [[0], 0],
    [[MAX_SAFE], 0],
    [[-MAX_SAFE], 0],
    [[MAX_SAFE, -MAX_SAFE], 0],
    [[MAX_SAFE, -1], 0],
    [[-MAX_SAFE, 1], 0],
  ];
  for (const [lines, basisPoints] of vectors) {
    const ref = assertClassifiedByExactTotal(lines, basisPoints);
    assert.equal(ref.reason, 'ok', 'a zero rate must never overflow for these vectors');
    assertMatchesReference(lines, basisPoints);
  }

  const upper = referenceLines([MAX_SAFE], 0);
  assert.equal(upper.exactTotal, MAX_SAFE_BIG);
  assert.equal(upper.expected, MAX_SAFE);
  const lower = referenceLines([-MAX_SAFE], 0);
  assert.equal(lower.exactTotal, -MAX_SAFE_BIG);
  assert.equal(lower.expected, -MAX_SAFE);

  for (const [label, fn] of IMPLEMENTATIONS) {
    assert.ok(Object.is(callOnce(fn, [MAX_SAFE], 0), MAX_SAFE), `${label} must accept an exact upper bound total`);
    assert.ok(Object.is(callOnce(fn, [-MAX_SAFE], 0), -MAX_SAFE), `${label} must accept an exact lower bound total`);
  }
});

test('negative zero lines are valid and every zero total is positive zero', () => {
  const lineSets = [[-0], [0], [-0, -0], [-0, 0], [0, -0], [-1, 1], [1, -1]];
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    for (const lines of lineSets) {
      const ref = assertMatchesReference(lines, basisPoints);
      assert.equal(ref.reason, 'ok');
      assert.equal(ref.exactTotal, 0n);
      for (const [label, fn] of IMPLEMENTATIONS) {
        const actual = callOnce(fn, lines, basisPoints);
        assert.ok(Object.is(actual, 0), `${label} ${describeValue(lines)} @${basisPoints} should be +0`);
        assert.ok(!Object.is(actual, -0), `${label} ${describeValue(lines)} @${basisPoints} must not be -0`);
      }
    }
  }
});

test('2**52 at 9999 fits and at 10000 overflows, for charges and refunds', () => {
  for (const cents of [2 ** 52, -(2 ** 52)]) {
    for (const basisPoints of [9999, 10000]) {
      const lines = [cents];
      const ref = assertClassifiedByExactTotal(lines, basisPoints);
      assert.ok(ref.valid);

      const product = BigInt(Math.abs(cents)) * BigInt(basisPoints);
      assert.ok(product > MAX_SAFE_BIG, 'vector must exercise products above the safe range');

      if (basisPoints === 10000) {
        assert.equal(ref.exactTotal, BigInt(cents) * 2n, 'a 100% rate must double the principal exactly');
        assert.equal(ref.reason, 'unsafe-line');
        assert.equal(ref.expected, null);
      } else {
        assert.equal(ref.reason, 'ok');
        assert.ok(ref.exactTotal >= -MAX_SAFE_BIG && ref.exactTotal <= MAX_SAFE_BIG);
        assert.equal(Math.sign(ref.expected), Math.sign(cents));
        assert.ok(Math.abs(ref.expected) >= Math.abs(cents));
      }

      assertMatchesReference(lines, basisPoints);

      for (const [label, fn] of IMPLEMENTATIONS) {
        const actual = callOnce(fn, lines, basisPoints);
        if (basisPoints === 10000) {
          assert.ok(actual === null, `${label} must reject the exact total ${ref.exactTotal}`);
        } else {
          assert.ok(actual !== null, `${label} must accept the exact total ${ref.exactTotal}`);
          assert.equal(actual, ref.expected);
        }
      }
    }
  }
});

test('an intermediate overflow returns null even when the final sum would fit', () => {
  const overflowing = [2 ** 52, 2 ** 52, -(2 ** 52)];
  const mirrored = [-(2 ** 52), -(2 ** 52), 2 ** 52];
  const recovered = [-(2 ** 52), 2 ** 52, 2 ** 52];

  for (const lines of [overflowing, mirrored]) {
    const finalTotal = lines.reduce((acc, line) => acc + BigInt(line), 0n);
    assert.ok(!outOfBounds(finalTotal), 'the final sum of this vector must fit, so only a prefix can overflow');

    const ref = assertClassifiedByExactTotal(lines, 0);
    assert.equal(ref.reason, 'unsafe-prefix');
    assert.equal(ref.index, 1);
    assert.ok(outOfBounds(ref.exactTotal));
    assert.equal(ref.expected, null);
    assertMatchesReference(lines, 0);

    for (const [label, fn] of IMPLEMENTATIONS) {
      assert.ok(
        callOnce(fn, lines, 0) === null,
        `${label} must return null on an intermediate overflow for ${describeValue(lines)}`,
      );
    }
  }

  const safeRef = assertClassifiedByExactTotal(recovered, 0);
  assert.equal(safeRef.reason, 'ok');
  assert.equal(safeRef.exactTotal, BigInt(2 ** 52));
  assertMatchesReference(recovered, 0);
});

test('totals beyond the safe bounds return null, classified by exact comparison', () => {
  const lineSets = [
    [MAX_SAFE],
    [MAX_SAFE - 1],
    [-MAX_SAFE],
    [-(MAX_SAFE - 1)],
    [2 ** 52],
    [2 ** 52 + 1],
    [-(2 ** 52)],
    [-(2 ** 52 + 1)],
    [2 ** 52, 2 ** 52],
    [-(2 ** 52), -(2 ** 52)],
    [2 ** 52, -(2 ** 52)],
    [MAX_SAFE, MAX_SAFE],
    [-MAX_SAFE, -MAX_SAFE],
    [MAX_SAFE, -MAX_SAFE],
    [MAX_SAFE, 1],
    [MAX_SAFE, -1],
    [-MAX_SAFE, -1],
    [-MAX_SAFE, 1],
    [2 ** 52, 2 ** 52, -(2 ** 52)],
    [-(2 ** 52), 2 ** 52, 2 ** 52],
  ];
  const rates = [0, 1, 3333, 4999, 5000, 5001, 7500, 9999, 10000];
  let overflowCount = 0;
  let safeCount = 0;

  for (const lines of lineSets) {
    for (const basisPoints of rates) {
      const ref = assertClassifiedByExactTotal(lines, basisPoints);
      if (ref.reason === 'ok') {
        safeCount += 1;
      } else {
        overflowCount += 1;
      }
      assertMatchesReference(lines, basisPoints);
    }
  }

  assert.ok(overflowCount > 0, 'the vector set must contain overflowing totals');
  assert.ok(safeCount > 0, 'the vector set must contain safe totals');
});

test('invalid array, line or rate returns null', () => {
  const invalidCases = [
    [[], 5000],
    [null, 5000],
    [undefined, 5000],
    [5, 5000],
    ['100', 5000],
    [{}, 5000],
    [{ 0: 1, length: 1 }, 5000],
    [[0.5], 5000],
    [[NaN], 5000],
    [[Infinity], 5000],
    [[-Infinity], 5000],
    [['100'], 5000],
    [[null], 5000],
    [[undefined], 5000],
    [[{}], 5000],
    [[1n], 5000],
    [[true], 5000],
    [[MAX_SAFE + 1], 5000],
    [[-(MAX_SAFE + 1)], 5000],
    [[2 ** 53], 5000],
    [[-(2 ** 53)], 5000],
    [[1, 0.5], 5000],
    [[1, '2'], 5000],
    [[1, null], 5000],
    [[100], -1],
    [[100], 10001],
    [[100], 1.5],
    [[100], -0.5],
    [[100], NaN],
    [[100], Infinity],
    [[100], '5000'],
    [[100], null],
    [[100], undefined],
    [[100], MAX_SAFE],
    [[100], 1n],
    [[], -1],
    [null, null],
  ];

  for (const [lines, basisPoints] of invalidCases) {
    const ref = referenceLines(lines, basisPoints);
    assert.equal(ref.valid, false, `${describeValue(lines)} @${describeValue(basisPoints)} must be invalid`);
    assert.equal(ref.expected, null);

    for (const [label, fn] of IMPLEMENTATIONS) {
      const actual = callOnce(fn, lines, basisPoints);
      assert.ok(
        actual === null,
        `${label} invoiceLines(${describeValue(lines)}, ${describeValue(basisPoints)}) should be null, got ${actual}`,
      );
    }
  }
});

test('sweep of signed single lines and cancelling pairs matches the independent reference', () => {
  const rates = [0, 1, 2, 3, 7, 333, 1666, 1667, 2500, 3333, 4999, 5000, 5001, 6250, 7500, 9999, 10000];
  for (let cents = -40; cents <= 40; cents += 1) {
    for (const basisPoints of rates) {
      assertMatchesReference([cents], basisPoints);
      assertMatchesReference([cents, -cents], basisPoints);
    }
  }
});
