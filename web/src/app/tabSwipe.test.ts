import assert from 'node:assert/strict';
import test from 'node:test';
import { swipeAxis, swipeStep } from './tabSwipe.ts';

test('axis stays undecided under 12px and horizontal motion must dominate', () => {
  assert.equal(swipeAxis(-11, 5), undefined);
  assert.equal(swipeAxis(12, 8), 'horizontal');
  assert.equal(swipeAxis(-20, 16), 'vertical');
  assert.equal(swipeAxis(3, -12), 'vertical');
});

test('a swipe needs 20% of the width or a deliberate flick', () => {
  assert.equal(swipeStep(-78, 400, 390), 1);
  assert.equal(swipeStep(78, 400, 390), -1);
  assert.equal(swipeStep(77, 400, 390), 0);
  assert.equal(swipeStep(36, 80, 390), -1);
  assert.equal(swipeStep(35, 60, 390), 0);
  assert.equal(swipeStep(36, 81, 390), 0);
});
