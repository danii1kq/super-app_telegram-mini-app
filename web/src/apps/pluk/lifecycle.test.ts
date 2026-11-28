import assert from 'node:assert/strict';
import { test } from 'node:test';
import { remainingDelay, resumedDeadline, shouldRunCanvas } from './lifecycle.ts';

test('canvas stops while inactive regardless of motion preference or food', () => {
  assert.equal(shouldRunCanvas(false, false, false), false);
  assert.equal(shouldRunCanvas(false, false, true), false);
  assert.equal(shouldRunCanvas(false, true, true), false);
});

test('reduced motion stops idle decoration but keeps feeding animated', () => {
  assert.equal(shouldRunCanvas(true, false, false), true);
  assert.equal(shouldRunCanvas(true, true, false), false);
  assert.equal(shouldRunCanvas(true, true, true), true);
});

test('paused timers retain their remaining delay instead of expiring in the background', () => {
  const remaining = remainingDelay(5_000, 4_250);
  assert.equal(remaining, 750);
  assert.equal(resumedDeadline(remaining, 100_000), 100_750);
  assert.equal(remainingDelay(4_000, 4_250), 0);
  assert.equal(resumedDeadline(-10, 100), 100);
});
