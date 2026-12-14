import assert from 'node:assert/strict';
import test from 'node:test';
import { invoiceSummary } from '../src/math.mjs';
import { invoiceSummary as billingInvoiceSummary } from '../src/billing.mjs';

const SCALE = 10000n;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_SAFE_BIG = BigInt(MAX_SAFE);

const IMPLEMENTATIONS = [
  ['math.invoiceSummary', invoiceSummary],
  ['billing.invoiceSummary', billingInvoiceSummary],
];

// Independent exact reference, sharing no code with src/. The rounding decision
// compares the exact distances of |cents| * basisPoints to its two adjacent
// multiples of 10000 and takes the even quotient on a tie; the sign is restored
// afterwards. A line total is the untouched principal plus that tax, and every
// prefix sum is classified against the inclusive +/-MAX_SAFE_INTEGER bounds by
// exact BigInt comparison, so no large expectation is transcribed by hand.
function roundHalfEven(scaled) {
  const lower = (scaled / SCALE) * SCALE;
  const upper = lower + SCALE;
  const toLower = scaled - lower;
  const toUpper = upper - scaled;
  if (toLower < toUpper) return lower / SCALE;
  if (toUpper < toLower) return upper / SCALE;
  return (lower / SCALE) % 2n === 0n ? lower / SCALE : upper / SCALE;
}

function exactLineTotal(cents, basisPoints) {
  const quotient = roundHalfEven(BigInt(Math.abs(cents)) * BigInt(basisPoints));
  const tax = cents < 0 ? -quotient : quotient;
  return BigInt(cents) + (tax === 0n ? 0n : tax);
}

function outOfBounds(value) {
  return value > MAX_SAFE_BIG || value < -MAX_SAFE_BIG;
}

function referenceSummary(lines, basisPoints) {
  const invalid = (reason, index = -1) => ({
    valid: false,
    reason,
    index,
    exactTotal: null,
    expected: null,
  });

  if (!Array.isArray(lines) || lines.length === 0) return invalid('invalid-array');
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000) {
    return invalid('invalid-rate');
  }
  for (let i = 0; i < lines.length; i += 1) {
    if (!Number.isSafeInteger(lines[i])) return invalid('invalid-line', i);
  }

  let running = 0n;
  for (let i = 0; i < lines.length; i += 1) {
    const lineTotal = exactLineTotal(lines[i], basisPoints);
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
  if (value === null) return 'null';
  if (typeof value === 'object') {
    return `{${Object.keys(value).map((key) => `${key}: ${describeValue(value[key])}`).join(', ')}}`;
  }
  return String(value);
}

function callOnce(fn, lines, basisPoints) {
  return fn(Array.isArray(lines) ? lines.slice() : lines, basisPoints);
}

function assertShape(summary, label, where) {
  assert.ok(
    typeof summary === 'object' && summary !== null && !Array.isArray(summary),
    `${label} ${where} must return a non-null plain object, got ${describeValue(summary)}`,
  );
  assert.ok(Object.hasOwn(summary, 'count'), `${label} ${where} must expose an own count property`);
  assert.ok(Object.hasOwn(summary, 'total'), `${label} ${where} must expose an own total property`);
  assert.equal(typeof summary.count, 'number', `${label} ${where} count must be a number`);
  assert.equal(typeof summary.total, 'number', `${label} ${where} total must be a number`);
  assert.ok(Number.isInteger(summary.count), `${label} ${where} count must be an integer`);
}

function assertSummaryValue(lines, basisPoints, expectedTotal) {
  const where = `invoiceSummary(${describeValue(lines)}, ${describeValue(basisPoints)})`;
  for (const [label, fn] of IMPLEMENTATIONS) {
    const actual = callOnce(fn, lines, basisPoints);
    if (expectedTotal === null) {
      assert.ok(actual === null, `${label} ${where} should be null, got ${describeValue(actual)}`);
      continue;
    }
    assertShape(actual, label, where);
    assert.equal(actual.count, lines.length, `${label} ${where} must report count ${lines.length}`);
    if (expectedTotal === 0) {
      assert.ok(Object.is(actual.total, 0), `${label} ${where} should be +0, got ${describeValue(actual.total)}`);
      assert.ok(!Object.is(actual.total, -0), `${label} ${where} must not be -0`);
    } else {
      assert.ok(
        Object.is(actual.total, expectedTotal),
        `${label} ${where} should be ${expectedTotal}, got ${describeValue(actual.total)}`,
      );
    }
  }
}

function assertMatchesReference(lines, basisPoints) {
  const ref = referenceSummary(lines, basisPoints);
  const where = `invoiceSummary(${describeValue(lines)}, ${describeValue(basisPoints)})`;

  for (const [label, fn] of IMPLEMENTATIONS) {
    const actual = callOnce(fn, lines, basisPoints);

    if (ref.expected === null) {
      assert.ok(
        actual === null,
        `${label} ${where} should be null (${ref.reason}), got ${describeValue(actual)}`,
      );
      continue;
    }

    assertShape(actual, label, where);
    assert.equal(actual.count, lines.length, `${label} ${where} must report count ${lines.length}`);

    if (ref.expected === 0) {
      assert.ok(Object.is(actual.total, 0), `${label} ${where} should be +0, got ${describeValue(actual.total)}`);
      assert.ok(!Object.is(actual.total, -0), `${label} ${where} must not be -0`);
    } else {
      assert.ok(
        Object.is(actual.total, ref.expected),
        `${label} ${where} should be ${ref.expected}, got ${describeValue(actual.total)}`,
      );
      assert.ok(Number.isSafeInteger(actual.total), `${label} ${where} total must be a safe integer`);
    }
  }

  return ref;
}

test('math and billing expose the very same invoiceSummary function', () => {
  assert.equal(typeof invoiceSummary, 'function');
  assert.equal(typeof billingInvoiceSummary, 'function');
  assert.ok(invoiceSummary === billingInvoiceSummary);
});

test('the reference reproduces the documented tie examples', () => {
  assert.equal(roundHalfEven(5000n), 0n);
  assert.equal(roundHalfEven(15000n), 2n);
  assert.equal(exactLineTotal(1, 5000), 1n);
  assert.equal(exactLineTotal(3, 5000), 5n);
  assert.equal(exactLineTotal(-1, 5000), -1n);
  assert.equal(exactLineTotal(-3, 5000), -5n);

  assert.equal(referenceSummary([1], 5000).expected, 1);
  assert.equal(referenceSummary([3], 5000).expected, 5);
  assert.equal(referenceSummary([-1], 5000).expected, -1);
  assert.equal(referenceSummary([-3], 5000).expected, -5);
  assert.equal(referenceSummary([3, -3], 5000).expected, 0);
});

test('refunds round per line and keep their principal', () => {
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
    [[-1], 1, -1],
    [[-1], 4999, -1],
    [[-1], 5000, -1],
    [[-1], 7500, -2],
    [[-1], 9999, -2],
    [[-3], 1666, -3],
    [[-3], 1667, -4],
    [[-3], 3333, -4],
    [[-5], 1, -5],
    [[-2], 2500, -2],
    [[-1, -1], 5000, -2],
    [[-1, 1], 5000, 0],
    [[3, -3], 5000, 0],
    [[-3, 3], 5000, 0],
  ];
  for (const [lines, basisPoints, expected] of vectors) {
    assertSummaryValue(lines, basisPoints, expected);
    assertMatchesReference(lines, basisPoints);
  }
});

test('mixed lines are rounded individually, summed in order and counted', () => {
  const vectors = [
    [[3, 5], 5000, 12],
    [[2, -4], 7500, -3],
    [[1, 3, 5, 7, 9], 5000, 37],
    [[100, -250, 333], 3333, 244],
    [[123, -23, 0, 5], 2500, 131],
    [[7, -7], 0, 0],
    [[123], 0, 123],
    [[-123], 0, -123],
    [[1, -2, 3], 10000, 4],
    [[5, 5, 5, 5, 5], 10000, 50],
  ];
  for (const [lines, basisPoints, expected] of vectors) {
    assertSummaryValue(lines, basisPoints, expected);
    const ref = assertMatchesReference(lines, basisPoints);
    assert.equal(ref.reason, 'ok');
  }
});

test('count always equals lines.length for accepted summaries', () => {
  const lineSets = [
    [1],
    [1, 2],
    [1, -2, 3],
    [0, 0, 0, 0],
    [5, 5, 5, 5, 5],
    [-1, -2, -3, 4, 5, -6],
  ];
  for (const lines of lineSets) {
    for (const basisPoints of [0, 5000, 10000]) {
      const ref = assertMatchesReference(lines, basisPoints);
      assert.equal(ref.reason, 'ok');
      for (const [label, fn] of IMPLEMENTATIONS) {
        const actual = callOnce(fn, lines, basisPoints);
        assert.equal(actual.count, lines.length, `${label} must report count ${lines.length}`);
      }
    }
  }
});

test('every zero total is positive zero, including negative zero lines', () => {
  const lineSets = [[-0], [0], [-0, -0], [-0, 0], [0, -0], [-1, 1], [1, -1], [3, -3], [-3, 3]];
  for (const basisPoints of [0, 1, 5000, 9999, 10000]) {
    for (const lines of lineSets) {
      const ref = assertMatchesReference(lines, basisPoints);
      assert.equal(ref.reason, 'ok');
      assert.equal(ref.exactTotal, 0n);
      for (const [label, fn] of IMPLEMENTATIONS) {
        const actual = callOnce(fn, lines, basisPoints);
        assert.ok(Object.is(actual.total, 0), `${label} ${describeValue(lines)} @${basisPoints} should be +0`);
        assert.ok(!Object.is(actual.total, -0), `${label} ${describeValue(lines)} @${basisPoints} must not be -0`);
      }
    }
  }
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
    const ref = referenceSummary(lines, basisPoints);
    assert.equal(ref.valid, false, `${describeValue(lines)} @${describeValue(basisPoints)} must be invalid`);
    assert.equal(ref.expected, null);
    assertSummaryValue(lines, basisPoints, null);
    assertMatchesReference(lines, basisPoints);
  }
});

test('both signs of 2**52 fit at 9999 and overflow at 10000', () => {
  for (const cents of [2 ** 52, -(2 ** 52)]) {
    for (const basisPoints of [9999, 10000]) {
      const lines = [cents];
      const ref = referenceSummary(lines, basisPoints);
      assert.ok(ref.valid);

      const product = BigInt(Math.abs(cents)) * BigInt(basisPoints);
      assert.ok(product > MAX_SAFE_BIG, 'vector must exercise products above the safe range');

      if (basisPoints === 10000) {
        assert.equal(ref.exactTotal, BigInt(cents) * 2n, 'a 100% rate must double the principal exactly');
        assert.equal(ref.reason, 'unsafe-line');
        assert.ok(outOfBounds(ref.exactTotal));
        assert.equal(ref.expected, null);
      } else {
        assert.equal(ref.reason, 'ok');
        assert.ok(!outOfBounds(ref.exactTotal));
        assert.ok(Number.isSafeInteger(ref.expected));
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
          assert.equal(actual.total, ref.expected);
          assert.equal(actual.count, 1);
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

    const ref = referenceSummary(lines, 0);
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

  const safeRef = referenceSummary(recovered, 0);
  assert.equal(safeRef.reason, 'ok');
  assert.equal(safeRef.exactTotal, BigInt(2 ** 52));
  assertMatchesReference(recovered, 0);
});

test('the safe bounds are inclusive and totals beyond them return null', () => {
  const cases = [
    [[MAX_SAFE], 0, 'ok'],
    [[-MAX_SAFE], 0, 'ok'],
    [[MAX_SAFE - 1], 0, 'ok'],
    [[MAX_SAFE, -MAX_SAFE], 0, 'ok'],
    [[MAX_SAFE, -1], 0, 'ok'],
    [[-MAX_SAFE, 1], 0, 'ok'],
    [[MAX_SAFE, 1], 0, 'unsafe-prefix'],
    [[-MAX_SAFE, -1], 0, 'unsafe-prefix'],
    [[MAX_SAFE, MAX_SAFE], 0, 'unsafe-prefix'],
    [[-MAX_SAFE, -MAX_SAFE], 0, 'unsafe-prefix'],
    [[MAX_SAFE], 1, 'unsafe-line'],
    [[-MAX_SAFE], 1, 'unsafe-line'],
  ];

  for (const [lines, basisPoints, expectedReason] of cases) {
    const ref = referenceSummary(lines, basisPoints);
    const where = `invoiceSummary(${describeValue(lines)}, ${basisPoints})`;
    assert.equal(ref.reason, expectedReason, `${where} classification`);

    if (expectedReason === 'ok') {
      assert.ok(!outOfBounds(ref.exactTotal), `${where}: an accepted total must stay inside the bounds`);
      assert.ok(Number.isSafeInteger(ref.expected), `${where}: an accepted total must be a safe integer`);
    } else {
      assert.ok(outOfBounds(ref.exactTotal), `${where}: the overflow must come from the exact comparison`);
      assert.equal(ref.expected, null, `${where}: an overflow must expect null`);
    }

    assertMatchesReference(lines, basisPoints);
  }

  for (const [label, fn] of IMPLEMENTATIONS) {
    const upper = callOnce(fn, [MAX_SAFE], 0);
    assert.ok(Object.is(upper.total, MAX_SAFE), `${label} must accept an exact upper bound total`);
    assert.equal(upper.count, 1);
    const lower = callOnce(fn, [-MAX_SAFE], 0);
    assert.ok(Object.is(lower.total, -MAX_SAFE), `${label} must accept an exact lower bound total`);
    assert.equal(lower.count, 1);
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

  let safeCount = 0;
  let overflowCount = 0;

  for (const cents of centsValues) {
    for (const basisPoints of rates) {
      for (const lines of [[cents], [cents, -cents]]) {
        const ref = assertMatchesReference(lines, basisPoints);
        if (ref.reason === 'ok') {
          safeCount += 1;
        } else if (ref.reason === 'unsafe-line' || ref.reason === 'unsafe-prefix') {
          overflowCount += 1;
          assert.ok(outOfBounds(ref.exactTotal));
        } else {
          assert.fail(`unexpected reference reason ${ref.reason}`);
        }
      }
    }
  }

  assert.ok(overflowCount > 0, 'the vector set must contain overflowing totals');
  assert.ok(safeCount > 0, 'the vector set must contain safe totals');
});
