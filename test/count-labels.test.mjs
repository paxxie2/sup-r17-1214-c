import assert from 'node:assert/strict';
import test from 'node:test';
import { countLabels } from '../src/math.mjs';

test('countLabels counts composed and decomposed accented letters once', () => {
  const values = ['Caf\u00e9', 'Cafe\u0301', 'CAF\u00c9'];
  const expected = 1;
  const actual = countLabels(values);
  assert.equal(actual, expected);
});

test('countLabels trims mixed whitespace and folds case', () => {
  const values = ['  a  ', 'a', '\tB\n', 'b', '\r\n Alpha \t'];
  const expected = 3;
  const actual = countLabels(values);
  assert.equal(actual, expected);
});

test('countLabels ignores blank-only inputs', () => {
  const values = [' ', '', '\t', '\n', '\r\n'];
  const expected = 0;
  const actual = countLabels(values);
  assert.equal(actual, expected);
});

test('countLabels returns zero for an empty list', () => {
  const values = [];
  const expected = 0;
  const actual = countLabels(values);
  assert.equal(actual, expected);
});

test('countLabels counts distinct normalized labels', () => {
  const values = ['Tag', ' tag ', 'TAG', 'Other'];
  const expected = 2;
  const actual = countLabels(values);
  assert.equal(actual, expected);
});
