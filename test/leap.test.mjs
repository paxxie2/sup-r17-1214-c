import assert from 'node:assert/strict';
import test from 'node:test';
import { daysInMonth, isLeapYear } from '../src/math.mjs';

const gregorianReference = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

test('isLeapYear is exported as a function', () => {
  assert.equal(typeof isLeapYear, 'function');
});

test('isLeapYear applies proleptic Gregorian rules', () => {
  assert.equal(isLeapYear(1900), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2025), false);
});

test('isLeapYear handles regular, century and 400-year years', () => {
  assert.equal(isLeapYear(2020), true);
  assert.equal(isLeapYear(2023), false);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2200), false);
  assert.equal(isLeapYear(2300), false);
  assert.equal(isLeapYear(2400), true);
  assert.equal(isLeapYear(1200), true);
  assert.equal(isLeapYear(1300), false);
});

test('isLeapYear enforces the inclusive 1000-9999 year range', () => {
  assert.equal(isLeapYear(1000), false);
  assert.equal(isLeapYear(9999), false);
  assert.equal(isLeapYear(999), false);
  assert.equal(isLeapYear(10000), false);
  assert.equal(isLeapYear(0), false);
  assert.equal(isLeapYear(-2024), false);
});

test('isLeapYear returns false for non-integer numeric inputs', () => {
  assert.equal(isLeapYear(2024.5), false);
  assert.equal(isLeapYear(2000.1), false);
  assert.equal(isLeapYear(1900.9), false);
  assert.equal(isLeapYear(NaN), false);
  assert.equal(isLeapYear(Infinity), false);
  assert.equal(isLeapYear(-Infinity), false);
  assert.equal(isLeapYear(-0), false);
});

test('isLeapYear returns false for non-number inputs without throwing', () => {
  const invalidYears = [
    '2024',
    '2000',
    '',
    null,
    undefined,
    {},
    [],
    [2024],
    true,
    false,
    () => {},
    new Date(2024, 1, 29),
    Symbol('2024'),
    2024n,
  ];
  for (const year of invalidYears) {
    assert.equal(isLeapYear(year), false);
  }

  assert.equal(isLeapYear(), false);
});

test('isLeapYear always returns a boolean', () => {
  const inputs = [1900, 2000, 2024, 2025, 999, 10000, 2024.5, NaN, '2024', null, undefined];
  for (const year of inputs) {
    assert.equal(typeof isLeapYear(year), 'boolean');
  }
});

test('isLeapYear matches the Gregorian rule for every year in range', () => {
  for (let year = 1000; year <= 9999; year += 1) {
    assert.equal(isLeapYear(year), gregorianReference(year), `year ${year}`);
  }
});

test('isLeapYear stays consistent with daysInMonth for February', () => {
  for (let year = 1000; year <= 9999; year += 1) {
    assert.equal(daysInMonth(year, 2), isLeapYear(year) ? 29 : 28, `year ${year}`);
  }
});
