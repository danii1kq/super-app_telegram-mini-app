import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonPair, comparisonPosition } from './comparison.ts';
import type { Picture } from './model.ts';

const pictures = ['final', 'sketch', 'color'].map((id, position) => ({ id, position, width: 100, height: 100 } satisfies Picture));

test('comparison defaults to the finished cover and first process picture', () => {
  const pair = comparisonPair(pictures);
  assert.equal(pair?.final.id, 'final');
  assert.equal(pair?.process.id, 'sketch');
  assert.deepEqual(pair?.stages.map(picture => picture.id), ['sketch', 'color']);
  assert.equal(comparisonPair(pictures, 'color')?.process.id, 'color');
  assert.equal(comparisonPair(pictures, 'missing')?.process.id, 'sketch');
  assert.equal(comparisonPair(pictures.slice(0, 1)), null);
});

test('comparison slider is bounded and survives invalid input', () => {
  assert.equal(comparisonPosition(-10), 0);
  assert.equal(comparisonPosition(110), 100);
  assert.equal(comparisonPosition(37), 37);
  assert.equal(comparisonPosition(Number.NaN), 50);
});
