import assert from 'node:assert/strict';
import test from 'node:test';
import { validDate } from '../src/math.mjs';

test('validDate accepts well-formed Gregorian dates', () => {
  assert.equal(validDate('2024-02-28'), true);
  assert.equal(validDate('2023-12-31'), true);
  assert.equal(validDate('1000-01-01'), true);
  assert.equal(validDate('9999-12-31'), true);
});

test('validDate applies proleptic Gregorian leap-year rules', () => {
  assert.equal(validDate('1900-02-29'), false);
  assert.equal(validDate('2000-02-29'), true);
  assert.equal(validDate('2024-02-29'), true);
  assert.equal(validDate('2023-02-29'), false);
  assert.equal(validDate('1900-02-28'), true);
  assert.equal(validDate('2000-02-28'), true);
});

test('validDate rejects days beyond the length of each month', () => {
  assert.equal(validDate('2024-04-31'), false);
  assert.equal(validDate('2024-06-31'), false);
  assert.equal(validDate('2024-09-31'), false);
  assert.equal(validDate('2024-11-31'), false);
  assert.equal(validDate('2024-01-32'), false);
  assert.equal(validDate('2024-01-00'), false);
  assert.equal(validDate('2024-00-10'), false);
  assert.equal(validDate('2024-13-01'), false);
  assert.equal(validDate('2024-04-30'), true);
  assert.equal(validDate('2024-01-31'), true);
});

test('validDate requires zero-padded YYYY-MM-DD format', () => {
  assert.equal(validDate('2024-2-29'), false);
  assert.equal(validDate('2024-02-9'), false);
  assert.equal(validDate('24-02-29'), false);
  assert.equal(validDate('2024/02/29'), false);
  assert.equal(validDate('20240229'), false);
  assert.equal(validDate('2024-02-290'), false);
  assert.equal(validDate('+024-02-29'), false);
  assert.equal(validDate(''), false);
});

test('validDate rejects whitespace anywhere in the string', () => {
  assert.equal(validDate('2024-02-29 '), false);
  assert.equal(validDate(' 2024-02-29'), false);
  assert.equal(validDate('2024-02-29\n'), false);
  assert.equal(validDate('2024-02-2 9'), false);
  assert.equal(validDate('2024 -02-29'), false);
  assert.equal(validDate('\t2024-02-29'), false);
});

test('validDate enforces the 1000-9999 year range', () => {
  assert.equal(validDate('0999-12-31'), false);
  assert.equal(validDate('0000-01-01'), false);
  assert.equal(validDate('1000-01-01'), true);
  assert.equal(validDate('9999-12-31'), true);
});

test('validDate rejects non-ASCII digits and separators', () => {
  assert.equal(validDate('２０２４-02-29'), false);
  assert.equal(validDate('2024-02-2９'), false);
  assert.equal(validDate('2024–02-29'), false);
});

test('validDate returns false for non-string inputs without throwing', () => {
  const nonStrings = [
    null,
    undefined,
    20240229,
    {},
    [],
    ['2024-02-29'],
    true,
    () => {},
    new Date(2024, 1, 29),
    Symbol('2024-02-29'),
  ];
  for (const value of nonStrings) {
    assert.equal(validDate(value), false);
  }
});

test('validDate always returns a boolean', () => {
  for (const value of ['2024-02-29', '2024-02-30', null, 7, undefined]) {
    assert.equal(typeof validDate(value), 'boolean');
  }
});
