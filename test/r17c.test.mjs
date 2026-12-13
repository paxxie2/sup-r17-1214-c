import assert from 'node:assert/strict';
import test from 'node:test';
import { add, uniqueLabels } from '../src/math.mjs';

test('uniqueLabels trims and lowercases labels', () => {
  assert.deepEqual(uniqueLabels(['  Alpha ', 'Beta\t']), ['alpha', 'beta']);
});

test('uniqueLabels keeps first occurrence order and drops duplicates', () => {
  assert.deepEqual(uniqueLabels(['A', 'a', ' A ']), ['a']);
  assert.deepEqual(uniqueLabels(['b', 'A', 'B', 'a']), ['b', 'a']);
});

test('uniqueLabels ignores blank labels', () => {
  assert.deepEqual(uniqueLabels(['x', '   ', '']), ['x']);
});

test('uniqueLabels returns an empty list for empty input', () => {
  assert.deepEqual(uniqueLabels([]), []);
});

test('existing add export is preserved', () => {
  assert.equal(add(-3, 2), -1);
  assert.equal(add(0, 7), 7);
});
