import assert from 'node:assert/strict';
import test from 'node:test';
import { daysInMonth } from '../src/math.mjs';

test('daysInMonth applies proleptic Gregorian leap-year rules for February', () => {
  assert.equal(daysInMonth(1900, 2), 28);
  assert.equal(daysInMonth(2000, 2), 29);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2023, 2), 28);
  assert.equal(daysInMonth(1900, 2), 28);
  assert.equal(daysInMonth(2100, 2), 28);
  assert.equal(daysInMonth(2400, 2), 29);
});

test('daysInMonth returns 30 for 30-day months', () => {
  assert.equal(daysInMonth(2024, 4), 30);
  assert.equal(daysInMonth(2024, 6), 30);
  assert.equal(daysInMonth(2024, 9), 30);
  assert.equal(daysInMonth(2024, 11), 30);
  assert.equal(daysInMonth(1900, 4), 30);
  assert.equal(daysInMonth(2000, 9), 30);
});

test('daysInMonth returns 31 for 31-day months', () => {
  const longMonths = [1, 3, 5, 7, 8, 10, 12];
  for (const month of longMonths) {
    assert.equal(daysInMonth(2024, month), 31);
  }
});

test('daysInMonth matches every month length of a leap and a common year', () => {
  const leap = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const common = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  for (let month = 1; month <= 12; month += 1) {
    assert.equal(daysInMonth(2024, month), leap[month - 1]);
    assert.equal(daysInMonth(2023, month), common[month - 1]);
  }
});

test('daysInMonth enforces the inclusive 1000-9999 year range', () => {
  assert.equal(daysInMonth(1000, 1), 31);
  assert.equal(daysInMonth(1000, 2), 28);
  assert.equal(daysInMonth(9999, 12), 31);
  assert.equal(daysInMonth(999, 1), 0);
  assert.equal(daysInMonth(999, 12), 0);
  assert.equal(daysInMonth(10000, 1), 0);
  assert.equal(daysInMonth(0, 1), 0);
  assert.equal(daysInMonth(-2024, 2), 0);
});

test('daysInMonth enforces the inclusive 1-12 month range', () => {
  assert.equal(daysInMonth(2024, 1), 31);
  assert.equal(daysInMonth(2024, 12), 31);
  assert.equal(daysInMonth(2024, 0), 0);
  assert.equal(daysInMonth(2024, 13), 0);
  assert.equal(daysInMonth(2024, -1), 0);
  assert.equal(daysInMonth(2024, 100), 0);
});

test('daysInMonth returns 0 for non-integer numeric inputs', () => {
  assert.equal(daysInMonth(2024.5, 2), 0);
  assert.equal(daysInMonth(2024, 2.5), 0);
  assert.equal(daysInMonth(2024.0, 2.0), 29);
  assert.equal(daysInMonth(NaN, 2), 0);
  assert.equal(daysInMonth(2024, NaN), 0);
  assert.equal(daysInMonth(Infinity, 2), 0);
  assert.equal(daysInMonth(2024, Infinity), 0);
  assert.equal(daysInMonth(-Infinity, 2), 0);
  assert.equal(daysInMonth(2024, -Infinity), 0);
  assert.equal(daysInMonth(-0, 1), 0);
});

test('daysInMonth returns 0 for non-number inputs without throwing', () => {
  const invalidYears = ['2024', '', null, undefined, {}, [], [2024], true, () => {}, new Date(2024, 1, 29), Symbol('2024')];
  for (const year of invalidYears) {
    assert.equal(daysInMonth(year, 2), 0);
  }

  const invalidMonths = ['2', '', null, undefined, {}, [], [2], true, () => {}, new Date(2024, 1, 29), Symbol('2')];
  for (const month of invalidMonths) {
    assert.equal(daysInMonth(2024, month), 0);
  }

  assert.equal(daysInMonth(), 0);
  assert.equal(daysInMonth(2024), 0);
});

test('daysInMonth always returns a number', () => {
  const inputs = [
    [2024, 2],
    [1900, 2],
    [2024, 4],
    [999, 1],
    [2024, 13],
    [2024.5, 2],
    ['2024', 2],
    [null, null],
    [undefined, undefined],
  ];
  for (const [year, month] of inputs) {
    assert.equal(typeof daysInMonth(year, month), 'number');
    assert.equal(Number.isFinite(daysInMonth(year, month)), true);
  }
});
