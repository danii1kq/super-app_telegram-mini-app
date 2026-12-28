import assert from 'node:assert/strict';
import test from 'node:test';
import { countdown, holidayYear } from './newYear.ts';

test('the holiday spans two local calendar years and ends after January 10', () => {
  assert.equal(holidayYear(new Date(2026, 11, 14, 23, 59)), undefined);
  assert.equal(holidayYear(new Date(2026, 11, 15)), 2027);
  assert.equal(holidayYear(new Date(2027, 0, 10, 23, 59)), 2027);
  assert.equal(holidayYear(new Date(2027, 0, 11)), undefined);
  assert.equal(holidayYear(new Date(2027, 11, 31)), 2028);
});

test('the last day switches to seconds and never displays zero before midnight', () => {
  const midnight = +new Date(2027, 0, 1);
  assert.deepEqual(countdown(2027, midnight - 86400000), { days: 1, hours: 0, minutes: 0 });
  assert.deepEqual(countdown(2027, midnight - 86399000), { hours: 23, minutes: 59, seconds: 59 });
  assert.deepEqual(countdown(2027, midnight - 1), { hours: 0, minutes: 0, seconds: 1 });
  assert.equal(countdown(2027, midnight), undefined);
});
