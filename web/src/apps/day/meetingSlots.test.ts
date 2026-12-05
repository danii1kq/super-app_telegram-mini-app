import assert from 'node:assert/strict';
import test from 'node:test';
import { availableMeetingSlots } from './meetingSlots.ts';

const day = '2026-12-07';
const local = (time: string) => new Date(day + 'T' + time).toISOString();
const busy = (start: string, end: string) => ({ starts_at: local(start), ends_at: local(end) });
const starts = (events: ReturnType<typeof busy>[], now = Date.parse(local('08:00'))) =>
  availableMeetingSlots(day, '09:00', '13:00', 60, events, now).map(slot => slot.starts_at);

test('free meeting slots use half-hour starts with exclusive event endpoints', () => {
  assert.deepEqual(starts([busy('10:00', '11:30'), busy('12:30', '13:30')]), [local('09:00'), local('11:30')]);
  assert.deepEqual(starts([busy('00:00', '23:59')]), []);
  assert.deepEqual(starts([busy('13:00', '14:00')]).at(-1), local('12:00'));
});

test('the next minute and dates beyond Pulse’s horizon cannot be proposed', () => {
  assert.equal(starts([], Date.parse(local('09:29')))[0], local('10:00'));
  assert.deepEqual(starts([], Date.parse(local('09:00')) - 31 * 86_400_000), []);
});
