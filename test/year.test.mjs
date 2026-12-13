import assert from 'node:assert/strict';
import test from 'node:test';
import { daysInYear, isLeapYear } from '../src/math.mjs';

test('daysInYear is exported as a function', () => {
  assert.equal(typeof daysInYear, 'function');
});

test('daysInYear returns 365 for common years', () => {
  assert.equal(daysInYear(1900), 365);
  assert.equal(daysInYear(2023), 365);
  assert.equal(daysInYear(2025), 365);
  assert.equal(daysInYear(2100), 365);
});

test('daysInYear returns 366 for leap years', () => {
  assert.equal(daysInYear(2000), 366);
  assert.equal(daysInYear(2024), 366);
  assert.equal(daysInYear(2020), 366);
  assert.equal(daysInYear(2400), 366);
});

test('daysInYear enforces the inclusive 1000-9999 year range', () => {
  assert.equal(daysInYear(1000), 365);
  assert.equal(daysInYear(9999), 365);
  assert.equal(daysInYear(999), 0);
  assert.equal(daysInYear(10000), 0);
  assert.equal(daysInYear(0), 0);
  assert.equal(daysInYear(-2024), 0);
});

test('daysInYear returns 0 for non-integer numeric inputs', () => {
  assert.equal(daysInYear(2024.5), 0);
  assert.equal(daysInYear(2000.1), 0);
  assert.equal(daysInYear(1900.9), 0);
  assert.equal(daysInYear(NaN), 0);
  assert.equal(daysInYear(Infinity), 0);
  assert.equal(daysInYear(-Infinity), 0);
  assert.equal(daysInYear(-0), 0);
});

test('daysInYear returns 0 for non-number inputs without throwing', () => {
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
    assert.equal(daysInYear(year), 0);
  }

  assert.equal(daysInYear(), 0);
});

test('daysInYear always returns a finite number', () => {
  const inputs = [1900, 2000, 2024, 2025, 1000, 9999, 999, 10000, 2024.5, NaN, Infinity, '2024', null, undefined];
  for (const year of inputs) {
    assert.equal(typeof daysInYear(year), 'number');
    assert.equal(Number.isFinite(daysInYear(year)), true);
  }
});

test('daysInYear stays consistent with isLeapYear for every year in range', () => {
  for (let year = 1000; year <= 9999; year += 1) {
    assert.equal(daysInYear(year), isLeapYear(year) ? 366 : 365, `year ${year}`);
  }
});

test('daysInYear returns 0 whenever isLeapYear rejects the input', () => {
  const rejected = [999, 10000, 0, -2024, 2024.5, NaN, Infinity, -Infinity, -0, '2024', '', null, undefined, {}, [], [2024], true, 2024n];
  for (const year of rejected) {
    assert.equal(isLeapYear(year), false, `isLeapYear(${String(year)})`);
    assert.equal(daysInYear(year), 0, `daysInYear(${String(year)})`);
  }
});
