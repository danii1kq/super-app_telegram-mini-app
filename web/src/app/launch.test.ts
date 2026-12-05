import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launchDestination } from './launch.ts';

test('shared links resolve to the matching launch screen', () => {
  assert.equal(launchDestination('feed_comment_8_2'), '/posts/8?comment=2');
  assert.equal(launchDestination('split_receipt_19'), '/apps/split/open/19');
  assert.equal(launchDestination('pulse_meeting_7'), '/apps/pulse/meetings/7');
  assert.equal(launchDestination('work_task_7'), '/apps/work/task/7');
  assert.equal(launchDestination('announcement_7'), '/profile/news/7');
  assert.equal(launchDestination('moderation_appeal_2'), '/profile/moderation?appeal=2');
});

test('an unrecognized launch value leaves routing to the default screen', () => {
  assert.equal(launchDestination('unknown'), undefined);
  assert.equal(launchDestination(''), undefined);
});
