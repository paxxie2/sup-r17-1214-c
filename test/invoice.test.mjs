import assert from 'node:assert/strict';
import test from 'node:test';

import { add, invoiceCents, taxCents } from '../src/math.mjs';
import { invoiceCents as billingInvoiceCents } from '../src/billing.mjs';

const SCALE = 10000n;
const MAX_RATE = 10000;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = -MAX_SAFE;

// Independent exact oracle. It shares no code with src/billing.mjs: the
// absolute scaled tax product is computed with BigInt, the exact distances to
// the two adjacent multiples of 10000 are compared, the even quotient wins an
// exact tie, the sign of the input is restored afterwards, and the resulting
// invoice total is classified against the inclusive safe bounds at runtime.
function isValidInput(cents, basisPoints) {
  return (
    Number.isSafeInteger(cents) &&
    Number.isSafeInteger(basisPoints) &&
    basisPoints >= 0 &&
    basisPoints <= MAX_RATE
  );
}

function referenceTax(cents, basisPoints) {
  const scaled = BigInt(Math.abs(cents)) * BigInt(basisPoints);
  const lowerQuotient = scaled / SCALE;
  const upperQuotient = lowerQuotient + 1n;
  const lowerDistance = scaled - lowerQuotient * SCALE;
  const upperDistance = upperQuotient * SCALE - scaled;

  let rounded;
  if (lowerDistance === upperDistance) {
    rounded = lowerQuotient % 2n === 0n ? lowerQuotient : upperQuotient;
  } else if (lowerDistance < upperDistance) {
    rounded = lowerQuotient;
  } else {
    rounded = upperQuotient;
  }

  return cents < 0 ? -rounded : rounded;
}

function referenceInvoice(cents, basisPoints) {
  if (!isValidInput(cents, basisPoints)) {
    return { kind: 'invalid', total: null, value: null };
  }

  const total = BigInt(cents) + referenceTax(cents, basisPoints);
  if (total > MAX_SAFE || total < MIN_SAFE) {
    return { kind: 'overflow', total, value: null };
  }

  return { kind: 'safe', total, value: total === 0n ? 0 : Number(total) };
}

function vectorLabel(cents, basisPoints) {
  const shownCents = Object.is(cents, -0) ? '-0' : String(cents);
  return `invoiceCents(${shownCents}, ${String(basisPoints)})`;
}

// Compares the implementation with the oracle and classifies the vector at
// runtime: invalid inputs and exact totals outside the inclusive safe range
// must produce null, safe totals must produce the exact integer with positive
// zero normalisation.
function checkVector(cents, basisPoints) {
  const label = vectorLabel(cents, basisPoints);
  const expected = referenceInvoice(cents, basisPoints);
  const actual = invoiceCents(cents, basisPoints);

  if (expected.kind !== 'safe') {
    assert.equal(actual, null, `${label} must be null (${expected.kind})`);
    return expected;
  }

  assert.equal(typeof actual, 'number', `${label} must return a number`);
  assert.ok(Number.isSafeInteger(actual), `${label} must stay a safe integer`);
  assert.equal(actual, expected.value, `${label} must match the exact reference total`);
  assert.ok(!Object.is(actual, -0), `${label} must never be -0`);
  if (expected.total === 0n) {
    assert.ok(Object.is(actual, 0), `${label} must be +0`);
  }

  return expected;
}

// Searches for a magnitude whose exact invoice total lands exactly on the
// positive safe boundary at the given rate, then mirrors it for refunds.
function findBoundaryVector(sign, basisPoints) {
  const rate = BigInt(basisPoints);
  const estimate = (MAX_SAFE * rate) / (SCALE + rate);
  const target = sign > 0 ? MAX_SAFE : MIN_SAFE;

  for (let delta = -50n; delta <= 50n; delta += 1n) {
    const taxGuess = estimate + delta;
    if (taxGuess <= 0n) continue;

    const magnitude = MAX_SAFE - taxGuess;
    if (magnitude <= 0n || magnitude > MAX_SAFE) continue;

    const cents = sign > 0 ? Number(magnitude) : -Number(magnitude);
    if (!Number.isSafeInteger(cents)) continue;

    const result = referenceInvoice(cents, basisPoints);
    if (result.kind === 'safe' && result.total === target) {
      return { cents, basisPoints, tax: referenceTax(cents, basisPoints) };
    }
  }

  return null;
}

function findAnyBoundaryVector(sign) {
  const rates = [];
  for (let rate = 1; rate <= 250; rate += 1) rates.push(rate);
  rates.push(5000, 9999);

  for (const rate of rates) {
    const hit = findBoundaryVector(sign, rate);
    if (hit !== null) return hit;
  }

  return null;
}

test('math.mjs re-exports the identical billing invoiceCents and keeps add and taxCents', () => {
  assert.equal(typeof invoiceCents, 'function');
  assert.equal(typeof billingInvoiceCents, 'function');
  assert.equal(invoiceCents, billingInvoiceCents);

  assert.equal(add(1, 2), 3);
  assert.equal(add(-3, 2), -1);
  assert.equal(add(0, 7), 7);

  assert.equal(taxCents(3, 5000), 2);
  assert.equal(taxCents(-3, 5000), -2);
  assert.ok(Object.is(taxCents(1, 5000), 0));
  assert.ok(Object.is(taxCents(-1, 5000), 0));
});

test('documented rate 5000 tie examples hold for the invoice total', () => {
  const cases = [
    [1, 5000, 0, 1],
    [3, 5000, 2, 5],
    [-1, 5000, 0, -1],
    [-3, 5000, -2, -5],
  ];

  for (const [cents, rate, expectedTax, expectedTotal] of cases) {
    const label = vectorLabel(cents, rate);
    assert.equal(referenceTax(cents, rate), BigInt(expectedTax), `${label} reference tax`);

    const result = checkVector(cents, rate);
    assert.equal(result.kind, 'safe', `${label} must be classified as safe`);
    assert.equal(result.value, expectedTotal, `${label} hand-derived total`);
    assert.equal(taxCents(cents, rate), expectedTax, `${label} rounded tax`);
  }
});

test('invoiceCents adds the already-rounded tax instead of rounding the combined total', () => {
  // 1 cent at 5000 basis points is an exact total of 1.5: rounding the total
  // would give 2, while the rounded tax is +0 so the invoice stays 1.
  assert.equal(referenceInvoice(1, 5000).value, 1);
  assert.equal(invoiceCents(1, 5000), 1);
  assert.ok(Object.is(taxCents(1, 5000), 0));

  assert.equal(referenceInvoice(-1, 5000).value, -1);
  assert.equal(invoiceCents(-1, 5000), -1);
  assert.ok(Object.is(taxCents(-1, 5000), 0));

  assert.equal(referenceInvoice(3, 5000).value, 5);
  assert.equal(invoiceCents(3, 5000), 5);
  assert.equal(taxCents(3, 5000), 2);

  assert.equal(referenceInvoice(-3, 5000).value, -5);
  assert.equal(invoiceCents(-3, 5000), -5);
  assert.equal(taxCents(-3, 5000), -2);
});

test('half ties round to even for charges and refunds at rate 2500', () => {
  const cases = [
    [2, 0, 2],
    [6, 2, 8],
    [10, 2, 12],
    [14, 4, 18],
    [-2, 0, -2],
    [-6, -2, -8],
    [-10, -2, -12],
    [-14, -4, -18],
  ];

  for (const [cents, expectedTax, expectedTotal] of cases) {
    const label = vectorLabel(cents, 2500);
    assert.equal(referenceTax(cents, 2500), BigInt(expectedTax), `${label} reference tax`);

    const result = checkVector(cents, 2500);
    assert.equal(result.kind, 'safe', `${label} must be classified as safe`);
    assert.equal(result.value, expectedTotal, `${label} hand-derived total`);
  }
});

test('tiny refunds round exactly and never produce negative zero', () => {
  const rates = [1, 4999, 5000, 5001, 9999, 10000];
  const totalsForMinusOne = new Map([
    [1, -1],
    [4999, -1],
    [5000, -1],
    [5001, -2],
    [9999, -2],
    [10000, -2],
  ]);

  for (const cents of [-1, -2, -3]) {
    for (const rate of rates) {
      const label = vectorLabel(cents, rate);
      const result = checkVector(cents, rate);

      assert.equal(result.kind, 'safe', `${label} must be classified as safe`);
      assert.ok(Number.isSafeInteger(result.value), `${label} reference total must be a safe integer`);
      assert.ok(!Object.is(invoiceCents(cents, rate), -0), `${label} must not be -0`);

      if (cents === -1) {
        assert.equal(result.value, totalsForMinusOne.get(rate), `${label} hand-derived total`);
      }
    }
  }
});

test('a zero rate leaves the amount untouched and normalises zero amounts', () => {
  const centsValues = [
    0,
    -0,
    1,
    -1,
    12345,
    -12345,
    2 ** 52,
    -(2 ** 52),
    Number.MAX_SAFE_INTEGER,
    -Number.MAX_SAFE_INTEGER,
  ];

  for (const cents of centsValues) {
    const label = vectorLabel(cents, 0);
    const result = checkVector(cents, 0);

    assert.equal(result.kind, 'safe', `${label} must be classified as safe`);
    assert.equal(result.total, BigInt(cents), `${label} reference total`);

    const actual = invoiceCents(cents, 0);
    if (Object.is(cents, 0) || Object.is(cents, -0)) {
      assert.ok(Object.is(actual, 0), `${label} must be +0`);
    } else {
      assert.equal(actual, cents, `${label} must be the untouched amount`);
    }
  }
});

test('negative zero input is valid and normalises to positive zero', () => {
  for (const rate of [0, 1, 5000, 9999, 10000]) {
    const label = vectorLabel(-0, rate);
    const result = checkVector(-0, rate);

    assert.equal(result.kind, 'safe', `${label} must be classified as safe`);
    assert.equal(result.total, 0n, `${label} reference total must be exactly zero`);

    const actual = invoiceCents(-0, rate);
    assert.ok(Object.is(actual, 0), `${label} must be +0`);
    assert.ok(!Object.is(actual, -0), `${label} must not be -0`);
  }
});

test('invalid cents, invalid rates and missing arguments return null', () => {
  const invalidCents = [
    NaN,
    Infinity,
    -Infinity,
    1.5,
    -0.5,
    '100',
    null,
    undefined,
    true,
    {},
    [],
    10n,
    2 ** 53,
    -(2 ** 53),
    Number.MAX_SAFE_INTEGER + 1,
    -Number.MAX_SAFE_INTEGER - 1,
  ];
  const invalidRates = [
    -1,
    10001,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    '5000',
    null,
    undefined,
    true,
    {},
    [],
    5000n,
    2 ** 53,
  ];

  for (const cents of invalidCents) {
    assert.equal(referenceInvoice(cents, 5000).kind, 'invalid', `reference cents ${String(cents)}`);
    assert.equal(invoiceCents(cents, 5000), null, `cents ${String(cents)}`);
  }

  for (const rate of invalidRates) {
    assert.equal(referenceInvoice(12345, rate).kind, 'invalid', `reference rate ${String(rate)}`);
    assert.equal(invoiceCents(12345, rate), null, `rate ${String(rate)}`);
  }

  assert.equal(invoiceCents(), null);
  assert.equal(invoiceCents(100), null);
  assert.equal(invoiceCents(NaN, NaN), null);
});

test('both signs of 2**52 fit at 9999 basis points and overflow at 10000', () => {
  for (const cents of [2 ** 52, -(2 ** 52)]) {
    const fitLabel = vectorLabel(cents, 9999);
    const fit = checkVector(cents, 9999);

    assert.equal(fit.kind, 'safe', `${fitLabel} must fit in the safe range`);
    assert.ok(Number.isSafeInteger(fit.value), `${fitLabel} reference total must be a safe integer`);
    assert.ok(
      Math.abs(fit.value) > Math.abs(cents),
      `${fitLabel} must include a non-zero tax on top of the amount`,
    );

    const fullLabel = vectorLabel(cents, 10000);
    const full = referenceInvoice(cents, 10000);

    assert.equal(full.kind, 'overflow', `${fullLabel} must be classified as overflow`);
    assert.equal(
      full.total,
      cents > 0 ? 2n ** 53n : -(2n ** 53n),
      `${fullLabel} exact total must double the amount`,
    );
    assert.ok(
      full.total > MAX_SAFE || full.total < MIN_SAFE,
      `${fullLabel} exact total must lie outside the inclusive safe bounds`,
    );

    checkVector(cents, 10000);
  }
});

test('both signs of Number.MAX_SAFE_INTEGER classify against the exact safe bounds', () => {
  for (const cents of [Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER]) {
    for (const rate of [0, 1, 9999, 10000]) {
      const label = vectorLabel(cents, rate);
      const result = checkVector(cents, rate);

      if (rate === 0) {
        assert.equal(result.kind, 'safe', `${label} must stay inside the safe range`);
        assert.equal(result.total, BigInt(cents), `${label} exact total`);
      } else {
        assert.equal(result.kind, 'overflow', `${label} must be classified as overflow`);
        assert.ok(
          result.total > MAX_SAFE || result.total < MIN_SAFE,
          `${label} exact total must lie outside the inclusive safe bounds`,
        );
      }
    }
  }
});

test('valid inputs whose exact invoice sum leaves the safe range return null', () => {
  const vectors = [
    [Number.MAX_SAFE_INTEGER, 1],
    [Number.MAX_SAFE_INTEGER, 10000],
    [-Number.MAX_SAFE_INTEGER, 1],
    [-Number.MAX_SAFE_INTEGER, 10000],
    [Number.MAX_SAFE_INTEGER - 1, 10000],
    [-(Number.MAX_SAFE_INTEGER - 1), 10000],
    [2 ** 52, 10000],
    [-(2 ** 52), 10000],
  ];

  for (const [cents, rate] of vectors) {
    const label = vectorLabel(cents, rate);
    const expected = referenceInvoice(cents, rate);

    assert.equal(expected.kind, 'overflow', `${label} must be classified as overflow at runtime`);
    assert.ok(
      expected.total > MAX_SAFE || expected.total < MIN_SAFE,
      `${label} exact total must lie outside the inclusive safe bounds`,
    );

    checkVector(cents, rate);
  }
});

test('a runtime-derived vector lands exactly on each safe boundary and its neighbour overflows', () => {
  for (const sign of [1, -1]) {
    const hit = findAnyBoundaryVector(sign);
    assert.ok(hit !== null, `no exact safe-boundary vector found for sign ${sign}`);

    const target = sign > 0 ? MAX_SAFE : MIN_SAFE;
    const label = vectorLabel(hit.cents, hit.basisPoints);

    assert.notEqual(hit.tax, 0n, `${label} boundary vector must carry a non-zero tax`);

    const result = checkVector(hit.cents, hit.basisPoints);
    assert.equal(result.kind, 'safe', `${label} must be classified as safe`);
    assert.equal(result.total, target, `${label} exact total must equal the safe boundary`);
    assert.equal(invoiceCents(hit.cents, hit.basisPoints), Number(target), `${label} boundary value`);

    const neighbourCents = sign > 0 ? hit.cents + 1 : hit.cents - 1;
    const neighbourLabel = vectorLabel(neighbourCents, hit.basisPoints);

    assert.ok(
      Number.isSafeInteger(neighbourCents),
      `${neighbourLabel} neighbour input must stay a safe integer`,
    );

    const neighbour = referenceInvoice(neighbourCents, hit.basisPoints);
    assert.equal(neighbour.kind, 'overflow', `${neighbourLabel} must be classified as overflow`);

    checkVector(neighbourCents, hit.basisPoints);
  }
});

test('sweep over signed amounts and rates matches the exact BigInt reference', () => {
  const centsValues = [
    -9007199254740991,
    -4503599627370496,
    -123456789,
    -10001,
    -9999,
    -14,
    -3,
    -2,
    -1,
    -0,
    0,
    1,
    2,
    3,
    14,
    9999,
    10001,
    123456789,
    4503599627370496,
    9007199254740991,
  ];
  const rates = [0, 1, 2500, 3333, 4999, 5000, 5001, 7500, 9999, 10000];

  for (const cents of centsValues) {
    for (const rate of rates) {
      checkVector(cents, rate);
    }
  }
});
