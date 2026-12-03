import assert from 'node:assert/strict';
import { test } from 'node:test';
import engine from '../engine.js';

test('lstsq returns minimum-norm coefficients for a rank-deficient design', () => {
  const rows = [[1, 1], [2, 2], [-4, -4], [3, 3]];
  const answer = engine.lstsq(rows, [2, 4, -8, 6], 2);
  assert.equal(answer.rank, 1);
  for (const v of answer) assert.ok(Math.abs(v-1) < 1e-12);
});

test('lstsq returns minimum-norm coefficients for an underdetermined design', () => {
  const rows = [[1, 1, 0], [0, 0, 2]];
  const answer = engine.lstsq(rows, [2, 6], 3);
  assert.equal(answer.rank, 2);
  for (const [i, v] of answer.entries()) assert.ok(Math.abs(v-[1, 1, 3][i]) < 1e-12);
});

test('lstsq applies the NumPy cutoff to singular values, not their squares', () => {
  const rows = [[1, 0, 0], [0, 1e-10, 0], [0, 0, 1e-17], [0, 0, 0]];
  const answer = engine.lstsq(rows, [1, 2e-10, 1, 0], 3);
  assert.equal(answer.rank, 2);
  for (const [i, v] of answer.entries()) assert.ok(Math.abs(v-[1, 2, 0][i]) < 1e-12);
});
